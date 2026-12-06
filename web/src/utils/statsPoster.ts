import type { ChampionInfo, SummonerProfilePayload } from '../../../shared/types';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fmtDuration(sec: number): string {
  if (!sec || sec <= 0) return '--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function downloadStatsPosterPng(
  profile: SummonerProfilePayload,
  championMap: Map<number, ChampionInfo>,
): boolean {
  if (!profile.summoner) return false;
  const W = 1200;
  const H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Deep Hextech dark gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.55, '#0c1424');
  bg.addColorStop(1, '#08101c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative glow orbs
  const glow1 = ctx.createRadialGradient(220, 140, 10, 220, 140, 320);
  glow1.addColorStop(0, 'rgba(10, 200, 185, 0.16)');
  glow1.addColorStop(1, 'rgba(10, 200, 185, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(980, 180, 10, 980, 180, 340);
  glow2.addColorStop(0, 'rgba(250, 204, 21, 0.12)');
  glow2.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Outer gold border frame
  roundRect(ctx, 20, 20, W - 40, H - 40, 20);
  ctx.strokeStyle = 'rgba(200, 170, 110, 0.38)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const fontBase = '"Microsoft YaHei", "PingFang SC", -apple-system, sans-serif';

  // Header brand + summoner identity
  ctx.fillStyle = '#0ac8b9';
  ctx.font = `800 15px ${fontBase}`;
  ctx.fillText('HEXWING · 海克斯僚机战绩海报', 52, 62);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 14px ${fontBase}`;
  const timeStr = new Date().toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.textAlign = 'right';
  ctx.fillText(`生成时间 ${timeStr}`, W - 52, 62);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 36px ${fontBase}`;
  ctx.fillText(profile.summoner.displayName, 52, 118);

  const rankText = (profile.ranked ?? [])
    .map((r) => `${r.label} ${r.tierCn}${r.division ? ' ' + r.division : ''} ${r.leaguePoints}LP`)
    .join('   ·   ');
  ctx.fillStyle = '#fde047';
  ctx.font = `700 15px ${fontBase}`;
  ctx.fillText(
    rankText || `Lv.${profile.summoner.summonerLevel} · 近 ${profile.overall.games} 场海克斯/大乱斗战绩`,
    52,
    148,
  );

  // Left card: Hidden MMR + Distribution Histogram + Performance Score
  roundRect(ctx, 52, 176, 360, 274, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const mmr = profile.mmrEstimate;
  ctx.fillStyle = '#fde047';
  ctx.font = `800 15px ${fontBase}`;
  ctx.fillText('预估海斗隐藏分 (MMR)', 76, 210);

  ctx.fillStyle = '#fef08a';
  ctx.font = `900 58px ${fontBase}`;
  ctx.fillText(mmr ? String(mmr.mmr) : '--', 74, 278);

  if (mmr) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 18px ${fontBase}`;
    ctx.fillText(`±${mmr.uncertainty}`, 236, 274);

    ctx.fillStyle = '#5eead4';
    ctx.font = `800 16px ${fontBase}`;
    ctx.fillText(`${mmr.equivalentTier} 水准  ·  ${mmr.percentileText}`, 76, 310);

    // Mini 0..4000 histogram
    const bins = mmr.histogramBins ?? [];
    if (bins.length > 0) {
      const barBaseY = 382;
      const barW = 24;
      const gap = 6;
      bins.forEach((hVal, idx) => {
        const bh = Math.max(4, Math.round((hVal / 100) * 52));
        const bx = 76 + idx * (barW + gap);
        ctx.fillStyle = idx === mmr.histogramMyBin ? '#facc15' : 'rgba(148, 163, 184, 0.28)';
        roundRect(ctx, bx, barBaseY - bh, barW, bh, 4);
        ctx.fill();
      });
    }

    // Performance score bar
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 14px ${fontBase}`;
    ctx.fillText(`综合表现分`, 76, 422);
    ctx.fillStyle = '#facc15';
    ctx.font = `900 18px ${fontBase}`;
    ctx.fillText(`${mmr.performanceScore100} / 100`, 166, 423);
    ctx.fillStyle = '#5eead4';
    ctx.font = `700 13px ${fontBase}`;
    ctx.fillText(mmr.performanceLabel, 286, 422);
  }

  // Right Top Card: 8 Performance Metrics (4x2 Grid)
  roundRect(ctx, 434, 176, 714, 186, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(10, 200, 185, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const perf = profile.performanceAverages;
  const ov = profile.overall;
  const metrics = [
    {
      label: '场均 KDA',
      val: (perf?.avgKdaRatio ?? ov.kdaRatio).toFixed(2),
      sub: `${perf?.avgKills ?? ov.avgKills}/${perf?.avgDeaths ?? ov.avgDeaths}/${perf?.avgAssists ?? ov.avgAssists}`,
    },
    {
      label: '参团率 (KP)',
      val: perf ? `${(perf.avgKillParticipation * 100).toFixed(1)}%` : '--',
      sub: '团队击杀参与',
    },
    {
      label: '伤害占比',
      val: perf ? `${(perf.avgDamageShare * 100).toFixed(1)}%` : '--',
      sub: '团队输出占比',
    },
    {
      label: '承伤占比',
      val: perf ? `${(perf.avgDamageTakenShare * 100).toFixed(1)}%` : '--',
      sub: '团队抗伤占比',
    },
    {
      label: '经济占比',
      val: perf ? `${(perf.avgGoldShare * 100).toFixed(1)}%` : '--',
      sub: '团队经济份额',
    },
    {
      label: '补刀占比',
      val: perf ? `${(perf.avgCsShare * 100).toFixed(1)}%` : '--',
      sub: '团队补刀份额',
    },
    {
      label: '伤害转化率',
      val: perf ? `${(perf.avgDamageConversion * 100).toFixed(1)}%` : '--',
      sub: '每金币输出效率',
    },
    {
      label: '场均时长',
      val: perf ? fmtDuration(perf.avgDurationSec) : '--',
      sub: `近 ${ov.games} 场有效局`,
    },
  ];

  metrics.forEach((m, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const mx = 458 + col * 172;
    const my = 208 + row * 78;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 13px ${fontBase}`;
    ctx.fillText(m.label, mx, my);
    ctx.fillStyle = '#f8fafc';
    ctx.font = `900 24px ${fontBase}`;
    ctx.fillText(m.val, mx, my + 30);
    ctx.fillStyle = '#64748b';
    ctx.font = `600 11.5px ${fontBase}`;
    ctx.fillText(m.sub, mx, my + 48);
  });

  // Right Middle Card: Win Rate + Red/Blue Side Split + Recent 10 W/L Form
  roundRect(ctx, 434, 380, 714, 130, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const wrPct = (ov.winRate * 100).toFixed(1);
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 13px ${fontBase}`;
  ctx.fillText(`近期胜率 (${ov.wins}胜 ${ov.losses}负)`, 458, 412);
  ctx.fillStyle = ov.winRate >= 0.5 ? '#4ade80' : '#f87171';
  ctx.font = `900 32px ${fontBase}`;
  ctx.fillText(`${wrPct}%`, 458, 452);

  // Recent 10 form dots
  const form = profile.recentMatches.slice(0, 10);
  form.forEach((m, i) => {
    const fx = 458 + i * 26;
    const fy = 472;
    roundRect(ctx, fx, fy, 20, 20, 5);
    ctx.fillStyle = m.win ? 'rgba(16, 185, 129, 0.28)' : 'rgba(248, 113, 113, 0.25)';
    ctx.fill();
    ctx.fillStyle = m.win ? '#6ee7b7' : '#fca5a5';
    ctx.font = `900 12px ${fontBase}`;
    ctx.fillText(m.win ? 'W' : 'L', fx + 4, fy + 15);
  });

  if (profile.sideSplit) {
    const { blue, red } = profile.sideSplit;
    ctx.fillStyle = '#38bdf8';
    ctx.font = `800 14px ${fontBase}`;
    ctx.fillText(
      `● 蓝方   ${blue.games}场   ${blue.wins}胜 ${blue.losses}负   胜率 ${(blue.winRate * 100).toFixed(1)}%`,
      770,
      432,
    );
    ctx.fillStyle = '#f87171';
    ctx.fillText(
      `● 红方   ${red.games}场   ${red.wins}胜 ${red.losses}负   胜率 ${(red.winRate * 100).toFixed(1)}%`,
      770,
      472,
    );
  }

  // Bottom Card: Top 5 Frequent Champions
  roundRect(ctx, 52, 532, W - 104, 134, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#c8aa6e';
  ctx.font = `800 14px ${fontBase}`;
  ctx.fillText('近期常用英雄 TOP 5', 76, 562);

  profile.topChampions.slice(0, 5).forEach((tc, idx) => {
    const ch = championMap.get(tc.championId);
    const cx = 76 + idx * 212;
    const cy = 582;
    roundRect(ctx, cx, cy, 198, 66, 10);
    ctx.fillStyle = 'rgba(10, 15, 28, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 16px ${fontBase}`;
    ctx.fillText(ch?.zhName ?? `#${tc.championId}`, cx + 14, cy + 28);

    ctx.fillStyle = tc.winRate >= 0.5 ? '#4ade80' : '#f87171';
    ctx.font = `800 14px ${fontBase}`;
    ctx.fillText(`${(tc.winRate * 100).toFixed(0)}%`, cx + 14, cy + 52);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 12.5px ${fontBase}`;
    ctx.fillText(`${tc.wins}胜${tc.games - tc.wins}负`, cx + 64, cy + 52);
  });

  // Trigger download
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const safeName = profile.summoner.gameName.replace(/[\\/:*?"<>|]/g, '_');
  a.href = dataUrl;
  a.download = `HexWing-战绩海报-${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}
