import {
  Crosshair,
  Flame,
  Radar,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { useMemo } from 'react';
import type {
  ChampionInfo,
  LiveBattlePayload,
  LiveBattlePlayer,
  LiveBattleTeam,
  LiveState,
} from '../../../shared/types';
import { computeChampionTierGrade } from './ChampionTierHub';

interface LiveBattleViewProps {
  battle: LiveBattlePayload | null;
  state: LiveState;
  championMap: Map<number, ChampionInfo>;
  onSelectChampion: (id: number) => void;
  onInspectPlayer: (puuid: string | undefined, summonerName: string) => void;
  onRefreshConnection: () => Promise<void>;
}

function formatTimeShort(ts: number): string {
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

export function LiveBattleStripCard({
  battle,
  championMap,
  onSelectChampion,
  onOpenFullBattle,
}: {
  battle: LiveBattlePayload | null;
  championMap: Map<number, ChampionInfo>;
  onSelectChampion: (id: number) => void;
  onOpenFullBattle?: () => void;
}) {
  if (!battle || battle.mode === 'empty' || !battle.allyTeam) return null;

  const isLive = battle.mode === 'live';
  const rows: Array<{ label: string; cls: 'ally' | 'enemy'; team: LiveBattleTeam | null }> = [
    { label: '己方', cls: 'ally', team: battle.allyTeam },
    ...(battle.enemyTeam ? [{ label: '敌方', cls: 'enemy' as const, team: battle.enemyTeam }] : []),
  ];

  return (
    <div className={`lb-obsidian-strip ${isLive ? 'is-live' : ''}`}>
      <div className="lb-obsidian-head">
        <div className="lb-obsidian-title">
          <span className={`lb-dot ${isLive ? 'live' : 'recent'}`} />
          <strong>本局双方海斗分</strong>
          <span className="lb-phase-tag">
            {isLive
              ? battle.phaseLabel
              : `${battle.phaseLabel}${battle.timestamp ? ` · ${formatTimeShort(battle.timestamp)}` : ''}`}
          </span>
        </div>
        <div className="lb-obsidian-meta">
          <span>
            己方均分 <b className="ally">{battle.allyTeam.avgMmr}</b>
            {battle.enemyTeam && (
              <>
                {' · '}敌方均分 <b className="enemy">{battle.enemyTeam.avgMmr}</b>
              </>
            )}
          </span>
          {onOpenFullBattle && (
            <button type="button" className="lb-jump-btn" onClick={onOpenFullBattle}>
              十人战力透视 →
            </button>
          )}
        </div>
      </div>

      <div className="lb-obsidian-rows">
        {rows.map((r) => {
          if (!r.team) return null;
          return (
            <div key={r.cls} className="lb-obsidian-row">
              <span className={`lb-side-label ${r.cls}`}>{r.label}</span>
              <div className="lb-pills-5">
                {[0, 1, 2, 3, 4].map((slotIdx) => {
                  const p = r.team!.players[slotIdx];
                  if (!p) {
                    return (
                      <div key={slotIdx} className="lb-mini-pill empty">
                        <span>待定</span>
                      </div>
                    );
                  }
                  const ch = championMap.get(p.championId);
                  return (
                    <button
                      key={`${r.cls}-${slotIdx}-${p.championId}`}
                      type="button"
                      className={`lb-mini-pill ${p.isSelf ? 'is-self' : ''} ${
                        p.tagTone === 'ace' ? 'is-ace' : ''
                      }`}
                      onClick={() => (onOpenFullBattle ? onOpenFullBattle() : ch && onSelectChampion(ch.id))}
                      title={`${p.summonerName} · ${ch?.zhName || ''} · 海斗分 ${p.estimatedMmr} (${p.tierCn})`}
                    >
                      {ch ? (
                        <img src={ch.iconUrl} alt={ch.zhName} />
                      ) : (
                        <span className="lb-mini-fb" />
                      )}
                      <strong className="lb-mini-mmr">{p.estimatedMmr}</strong>
                      {p.tagLabel && (
                        <em className={`lb-mini-tag ${p.tagTone || ''}`}>{p.tagLabel}</em>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LiveBattleView({
  battle,
  state,
  championMap,
  onSelectChampion,
  onInspectPlayer,
  onRefreshConnection,
}: LiveBattleViewProps) {
  const isLive = battle?.mode === 'live';
  const allyTeam = battle?.allyTeam ?? null;
  const enemyTeam = battle?.enemyTeam ?? null;

  const intel = useMemo(() => {
    const enemyAce = enemyTeam?.players
      .slice()
      .sort((a, b) => b.estimatedMmr - a.estimatedMmr)[0];
    const enemyWeak = enemyTeam?.players
      .slice()
      .sort((a, b) => (a.avgScoreDecimal ?? 65) - (b.avgScoreDecimal ?? 65) || a.estimatedMmr - b.estimatedMmr)[0];
    const allyAce = allyTeam?.players
      .slice()
      .sort((a, b) => b.estimatedMmr - a.estimatedMmr)[0];
    return { enemyAce, enemyWeak, allyAce };
  }, [allyTeam, enemyTeam]);

  const renderPlayerCard = (p: LiveBattlePlayer, isAlly: boolean) => {
    const ch = championMap.get(p.championId);
    const heroGrade = ch ? computeChampionTierGrade(ch) : null;
    const hasLiveKda =
      typeof p.liveKills === 'number' &&
      typeof p.liveDeaths === 'number' &&
      typeof p.liveAssists === 'number';
    const [namePart, tagPart] = p.summonerName.includes('#')
      ? [
          p.summonerName.slice(0, p.summonerName.indexOf('#')),
          p.summonerName.slice(p.summonerName.indexOf('#')),
        ]
      : [p.summonerName, ''];

    return (
      <div
        key={`${p.teamId}-${p.slotIndex}-${p.championId}`}
        className={`lb-player-card ${p.isSelf ? 'is-self' : ''} ${
          p.tagTone === 'ace' ? 'is-ace' : ''
        }`}
      >
        <div className="lb-pc-left">
          <button
            type="button"
            className="lb-pc-avatar"
            onClick={() => ch && onSelectChampion(ch.id)}
            title={ch ? `查看 ${ch.zhName} 海克斯与出装攻略` : ''}
          >
            {ch ? <img src={ch.iconUrl} alt={ch.zhName} /> : <div className="hm-p-avatar-fb" />}
            {p.liveLevel && <span className="hm-p-lv">{p.liveLevel}</span>}
          </button>

          <div className="lb-pc-ident">
            <div className="lb-pc-name-row">
              <button
                type="button"
                className="lb-pc-name-btn"
                disabled={!state.lcuConnected}
                onClick={() => onInspectPlayer(p.puuid, p.summonerName)}
                title={
                  state.lcuConnected
                    ? `点击深度查询 ${p.summonerName} 的近期 20 场战绩与海斗人格`
                    : '启动英雄联盟客户端后可点击穿透查分'
                }
              >
                <strong>{namePart}</strong>
                {tagPart && <small>{tagPart}</small>}
              </button>
              {p.tagLabel && (
                <span className={`lb-role-badge ${p.tagTone || ''}`}>{p.tagLabel}</span>
              )}
            </div>

            <div className="lb-pc-hero-row">
              <span>{ch?.zhName ?? `英雄 #${p.championId}`}</span>
              {heroGrade && (
                <span className={`hw-tier-pill ${heroGrade.toLowerCase()}`}>{heroGrade}</span>
              )}
              {ch?.winRate !== undefined && (
                <span className="lb-hero-wr">
                  英雄胜率 {(ch.winRate * 100).toFixed(1)}%
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="lb-pc-mid">
          {hasLiveKda && (
            <div className="lb-pc-stat">
              <span>{isLive ? '当前战绩' : '本局战绩'}</span>
              <strong>
                {p.liveKills} / <em className="d">{p.liveDeaths}</em> / {p.liveAssists}
              </strong>
            </div>
          )}
          {p.recentWinRate !== undefined && (
            <div className="lb-pc-stat">
              <span>近{p.recentGames ?? ''}场胜率</span>
              <strong className={p.recentWinRate >= 0.5 ? 'pos' : 'neg'}>
                {(p.recentWinRate * 100).toFixed(0)}%
              </strong>
            </div>
          )}
          {p.avgScoreDecimal !== undefined && (
            <div className="lb-pc-stat">
              <span>表现评分</span>
              <strong>{p.avgScoreDecimal.toFixed(1)}</strong>
            </div>
          )}
        </div>

        <div className="lb-pc-mmr">
          <strong className={isAlly ? 'ally' : 'enemy'}>{p.estimatedMmr}</strong>
          <span>{p.tierCn}</span>
        </div>
      </div>
    );
  };

  return (
    <div className="tier-hub-wrap">
      <div className="tier-hub-inner">
        {/* Hero Header */}
        <section className="home-card lb-top-banner">
          <div className="lb-top-left">
            <div className={`dl-hero-icon ${isLive ? 'live-glow' : ''}`}>
              <Radar size={22} color={isLive ? '#34d399' : '#c8aa6e'} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2>对战十人海斗分 · 实时侦察中心</h2>
                <span className={`dl-status-pill ${isLive ? 'ok' : 'new'}`}>
                  {isLive ? '● 实时对局连接中' : battle?.mode === 'recent' ? '最近一局复盘快照' : '等待开局'}
                </span>
              </div>
              <span>
                进入选人、读条或对局后自动拉取本局全部 10 名玩家的隐藏海斗分、近期胜率、大腿威胁与突破口（游戏内右上角悬浮窗亦支持一键展开「十人分」）
              </span>
            </div>
          </div>

          <button
            type="button"
            className="secondary-btn"
            onClick={() => void onRefreshConnection()}
          >
            <RefreshCw size={14} />
            立即刷新侦察
          </button>
        </section>

        {battle && battle.mode !== 'empty' && allyTeam ? (
          <>
            {/* Compact 2x5 Obsidian Strip (Screenshot 4 Flagship Style) */}
            <LiveBattleStripCard
              battle={battle}
              championMap={championMap}
              onSelectChampion={onSelectChampion}
            />

            {/* Tactical Intelligence Summary Cards */}
            {(intel.enemyAce || intel.enemyWeak || intel.allyAce) && (
              <div className="lb-intel-grid">
                {intel.allyAce && (
                  <div className="home-card lb-intel-card ally">
                    <div className="lb-intel-label">
                      <Trophy size={14} color="#5eead4" />
                      <span>己方最高分核心</span>
                    </div>
                    <div className="lb-intel-main">
                      <strong>{intel.allyAce.summonerName}</strong>
                      <b className="mmr">{intel.allyAce.estimatedMmr} 分</b>
                    </div>
                    <span className="lb-intel-sub">
                      使用 {championMap.get(intel.allyAce.championId)?.zhName || '英雄'} ·{' '}
                      {intel.allyAce.tierCn}
                    </span>
                  </div>
                )}

                {intel.enemyAce && (
                  <div className="home-card lb-intel-card threat">
                    <div className="lb-intel-label">
                      <Flame size={14} color="#f87171" />
                      <span>敌方头号威胁（重点针对）</span>
                    </div>
                    <div className="lb-intel-main">
                      <strong>{intel.enemyAce.summonerName}</strong>
                      <b className="mmr">{intel.enemyAce.estimatedMmr} 分</b>
                    </div>
                    <span className="lb-intel-sub">
                      使用 {championMap.get(intel.enemyAce.championId)?.zhName || '英雄'} ·{' '}
                      {intel.enemyAce.tierCn}
                    </span>
                  </div>
                )}

                {intel.enemyWeak && intel.enemyWeak !== intel.enemyAce && (
                  <div className="home-card lb-intel-card target">
                    <div className="lb-intel-label">
                      <Crosshair size={14} color="#facc15" />
                      <span>敌方战术突破口</span>
                    </div>
                    <div className="lb-intel-main">
                      <strong>{intel.enemyWeak.summonerName}</strong>
                      <b className="mmr">{intel.enemyWeak.estimatedMmr} 分</b>
                    </div>
                    <span className="lb-intel-sub">
                      使用 {championMap.get(intel.enemyWeak.championId)?.zhName || '英雄'}
                      {intel.enemyWeak.avgScoreDecimal
                        ? ` · 评分 ${intel.enemyWeak.avgScoreDecimal.toFixed(1)}`
                        : ''}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Win Probability Comparison Bar */}
            {enemyTeam && (
              <section className="home-card lb-prob-card">
                <div className="lb-prob-head">
                  <span className="ally">
                    <Shield size={14} /> 己方阵容 · 平均海斗分 <b>{allyTeam.avgMmr}</b>（纸面胜面{' '}
                    {allyTeam.winProbPct}%）
                  </span>
                  <span className="enemy">
                    敌方阵容 · 平均海斗分 <b>{enemyTeam.avgMmr}</b>（纸面胜面{' '}
                    {enemyTeam.winProbPct}%） <Swords size={14} />
                  </span>
                </div>
                <div className="lb-prob-bar">
                  <div
                    className="lb-prob-ally"
                    style={{ width: `${allyTeam.winProbPct}%` }}
                  />
                  <div
                    className="lb-prob-enemy"
                    style={{ width: `${enemyTeam.winProbPct}%` }}
                  />
                </div>
              </section>
            )}

            {/* 5v5 Full Tactical Scouting Matrix */}
            <div className={`lb-teams-grid ${enemyTeam ? 'two-cols' : 'one-col'}`}>
              <section className="home-card lb-team-panel ally">
                <div className="lb-team-header">
                  <div className="lb-team-title">
                    <span className="md-team-dot blue" />
                    <strong>己方队伍</strong>
                    <span>
                      {allyTeam.knownCount}/{allyTeam.players.length}人有分
                    </span>
                  </div>
                  <div className="lb-team-avg">
                    平均海斗分 <b>{allyTeam.avgMmr}</b>
                  </div>
                </div>
                <div className="lb-team-list">
                  {allyTeam.players.map((p) => renderPlayerCard(p, true))}
                </div>
              </section>

              {enemyTeam && (
                <section className="home-card lb-team-panel enemy">
                  <div className="lb-team-header">
                    <div className="lb-team-title">
                      <span className="md-team-dot red" />
                      <strong>敌方队伍</strong>
                      <span>
                        {enemyTeam.knownCount}/{enemyTeam.players.length}人有分
                      </span>
                    </div>
                    <div className="lb-team-avg">
                      平均海斗分 <b>{enemyTeam.avgMmr}</b>
                    </div>
                  </div>
                  <div className="lb-team-list">
                    {enemyTeam.players.map((p) => renderPlayerCard(p, false))}
                  </div>
                </section>
              )}
            </div>
          </>
        ) : (
          <section className="home-card hm-empty-card">
            <Sparkles size={28} color="#c8aa6e" />
            <h3>等待进入对局或连接英雄联盟客户端</h3>
            <p>
              打开英雄联盟客户端后，无论是正在进行的选人/读条/对局，还是你刚打完的最近一局，这里都会实时呈现全场 10 位玩家的海斗隐藏分、大腿威胁与突破口分析。
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
