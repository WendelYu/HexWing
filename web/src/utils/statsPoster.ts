import type {
  AugmentRarity,
  ChampionInfo,
  HextechPersona,
  SummonerProfilePayload,
} from '../../../shared/types';

export type PosterTheme = 'parchment' | 'obsidian';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fmtDuration(sec: number): string {
  if (!sec || sec <= 0) return '--:--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function fmtDateCn(ts: number): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const mm = d.getMonth() + 1;
    const dd = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}月${dd}日 ${hh}:${mi}`;
  } catch {
    return '';
  }
}

function fmtCutoffTime(ts: number | null): string {
  const d = ts ? new Date(ts) : new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

function proxyImgUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  if (
    rawUrl.startsWith('https://ddragon.leagueoflegends.com/') ||
    rawUrl.startsWith('https://raw.communitydragon.org/')
  ) {
    return `/api/ddragon-img?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

const loadedImageCache = new Map<string, HTMLImageElement | null>();

function loadImageSafe(rawUrl: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  if (!rawUrl) return Promise.resolve(null);
  const url = proxyImgUrl(rawUrl);
  if (loadedImageCache.has(url)) {
    return Promise.resolve(loadedImageCache.get(url) ?? null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      loadedImageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      loadedImageCache.set(url, null);
      resolve(null);
    };
    img.src = url;
  });
}

function drawRoundedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fallbackFill: string,
) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, x, y, w, h);
  } else {
    ctx.fillStyle = fallbackFill;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function drawFeatheredSplash(
  ctx: CanvasRenderingContext2D,
  splashImg: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  alpha: number,
) {
  const off = document.createElement('canvas');
  off.width = Math.round(boxW * 2);
  off.height = Math.round(boxH * 2);
  const octx = off.getContext('2d');
  if (!octx) return;

  // Cover-crop right/center of champion splash
  const sw = splashImg.naturalWidth || 1215;
  const sh = splashImg.naturalHeight || 717;
  const targetRatio = boxW / boxH;
  const srcRatio = sw / sh;
  let cw = sw;
  let ch = sh;
  let cx = 0;
  let cy = 0;
  if (srcRatio > targetRatio) {
    cw = sh * targetRatio;
    cx = Math.max(0, (sw - cw) * 0.62);
  } else {
    ch = sw / targetRatio;
    cy = Math.max(0, (sh - ch) * 0.22);
  }

  octx.globalAlpha = alpha;
  octx.drawImage(splashImg, cx, cy, cw, ch, 0, 0, off.width, off.height);

  // Apply radial + left-edge feather mask so splash melts organically into background
  octx.globalCompositeOperation = 'destination-in';
  octx.globalAlpha = 1;
  const rad = octx.createRadialGradient(
    off.width * 0.56,
    off.height * 0.48,
    off.height * 0.1,
    off.width * 0.56,
    off.height * 0.48,
    off.width * 0.55,
  );
  rad.addColorStop(0, 'rgba(0,0,0,1)');
  rad.addColorStop(0.62, 'rgba(0,0,0,0.82)');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  octx.fillStyle = rad;
  octx.fillRect(0, 0, off.width, off.height);

  ctx.drawImage(off, boxX, boxY, boxW, boxH);
}

function fallbackPersona(profile: SummonerProfilePayload): HextechPersona {
  if (profile.persona) return profile.persona;
  const kda = profile.hextech?.games ? profile.hextech.kdaRatio : profile.overall.kdaRatio;
  if (kda >= 4.2) {
    return {
      code: 'CUGK',
      title: '泉水禁区大魔王',
      motto: '只要我还站着，对面就别想推过中线！',
      tags: ['全能大核', '不死炮台'],
    };
  }
  return {
    code: 'FUGN',
    title: '团战特效导演',
    motto: '看好了，这波开五个！',
    tags: ['冲阵先锋', '团战发动机'],
  };
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export async function renderStatsPosterCanvas(
  profile: SummonerProfilePayload,
  championMap: Map<number, ChampionInfo>,
  ddragonVersion = '16.23.1',
  theme: PosterTheme = 'parchment',
): Promise<HTMLCanvasElement | null> {
  if (!profile.summoner) return null;

  const isLight = theme === 'parchment';
  const SCALE = 2; // 2x Retina ultra-crisp output
  const hexOnlyMatches = profile.recentMatches.filter((m) => m.isHextechAram);
  const shownMatches = (hexOnlyMatches.length > 0 ? hexOnlyMatches : profile.recentMatches).slice(0, 5);
  const W = 1020;
  const H = 610 + Math.max(1, shownMatches.length) * 98 + 84;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);

  const ver = ddragonVersion || '16.23.1';
  const highlightChampId =
    profile.highlightMatch?.championId ??
    profile.topChampions[0]?.championId ??
    shownMatches[0]?.championId ??
    0;
  const highlightChamp = highlightChampId ? championMap.get(highlightChampId) : undefined;
  const splashUrl = highlightChamp
    ? `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${highlightChamp.alias}_0.jpg`
    : '';

  // Preload all required images concurrently
  const itemUrls = new Set<string>();
  const heroUrls = new Set<string>();
  for (const m of shownMatches) {
    const ch = championMap.get(m.championId);
    if (ch?.iconUrl) heroUrls.add(ch.iconUrl);
    for (const itemId of m.items.slice(0, 6)) {
      if (itemId > 0) {
        itemUrls.add(`https://ddragon.leagueoflegends.com/cdn/${ver}/img/item/${itemId}.png`);
      }
    }
  }

  const [avatarImg, splashImg] = await Promise.all([
    loadImageSafe(profile.summoner.profileIconUrl),
    loadImageSafe(splashUrl),
    ...Array.from(heroUrls).map((u) => loadImageSafe(u)),
    ...Array.from(itemUrls).map((u) => loadImageSafe(u)),
  ]);

  const palette = isLight
    ? {
        bgTop: '#f7f3e8',
        bgBot: '#efe9da',
        cardBorder: 'rgba(138, 114, 72, 0.28)',
        hairline: 'rgba(138, 114, 72, 0.18)',
        ink: '#1c1917',
        inkSub: '#57534e',
        inkMuted: '#78716c',
        accentGold: '#966c23',
        winText: '#286c49',
        winBg: 'rgba(40, 108, 73, 0.1)',
        winBorder: 'rgba(40, 108, 73, 0.45)',
        lossText: '#a94438',
        lossBg: 'rgba(169, 68, 56, 0.09)',
        lossBorder: 'rgba(169, 68, 56, 0.42)',
        imgFallback: '#e2dac8',
      }
    : {
        bgTop: '#0b101d',
        bgBot: '#10182b',
        cardBorder: 'rgba(200, 170, 110, 0.36)',
        hairline: 'rgba(148, 163, 184, 0.16)',
        ink: '#f8fafc',
        inkSub: '#cbd5e1',
        inkMuted: '#94a3b8',
        accentGold: '#e5c07b',
        winText: '#34d399',
        winBg: 'rgba(16, 185, 129, 0.14)',
        winBorder: 'rgba(52, 211, 153, 0.5)',
        lossText: '#f87171',
        lossBg: 'rgba(239, 68, 68, 0.14)',
        lossBorder: 'rgba(248, 113, 113, 0.48)',
        imgFallback: '#1e293b',
      };

  const fontSans = '"PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif';
  const fontSerif = 'Georgia, "Times New Roman", "Songti SC", "STSong", "SimSun", serif';

  // 1. Background canvas & subtle frame
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(1, palette.bgBot);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  if (isLight) {
    const warmOrb = ctx.createRadialGradient(820, 180, 20, 820, 180, 360);
    warmOrb.addColorStop(0, 'rgba(202, 164, 94, 0.16)');
    warmOrb.addColorStop(1, 'rgba(202, 164, 94, 0)');
    ctx.fillStyle = warmOrb;
    ctx.fillRect(0, 0, W, H);
  } else {
    const hexOrb = ctx.createRadialGradient(800, 170, 20, 800, 170, 380);
    hexOrb.addColorStop(0, 'rgba(200, 170, 110, 0.15)');
    hexOrb.addColorStop(1, 'rgba(200, 170, 110, 0)');
    ctx.fillStyle = hexOrb;
    ctx.fillRect(0, 0, W, H);
  }

  roundRect(ctx, 18, 18, W - 36, H - 36, 14);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 2. Feathered Signature Champion Splash on Top-Right
  if (splashImg) {
    drawFeatheredSplash(ctx, splashImg, 625, 86, 355, 245, isLight ? 0.85 : 0.62);
  }

  // 3. Top Summoner Header
  const padX = 48;
  drawRoundedImage(ctx, avatarImg, padX, 42, 54, 54, 27, palette.imgFallback);
  ctx.beginPath();
  ctx.arc(padX + 27, 42 + 27, 27, 0, Math.PI * 2);
  ctx.strokeStyle = palette.accentGold;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = palette.ink;
  ctx.font = `700 28px ${fontSerif}`;
  ctx.fillText(profile.summoner.displayName, padX + 68, 68);

  const primaryStats =
    profile.hextech && profile.hextech.games > 0
      ? profile.hextech
      : profile.aram.games > 0
        ? profile.aram
        : profile.overall;
  const regionTag = profile.summoner.regionName ? `【${profile.summoner.regionName}】 · ` : '';
  const rankTag =
    profile.ranked && profile.ranked[0]
      ? `${profile.ranked[0].label} ${profile.ranked[0].tierCn}${profile.ranked[0].division ? ' ' + profile.ranked[0].division : ''} · `
      : '';
  ctx.fillStyle = palette.inkSub;
  ctx.font = `500 13.5px ${fontSans}`;
  ctx.fillText(
    `${regionTag}${rankTag}海克斯大乱斗 ${primaryStats.games} 局 · Lv. ${profile.summoner.summonerLevel}`,
    padX + 68,
    91,
  );

  // Brand top-right
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.ink;
  ctx.font = `800 15px ${fontSerif}`;
  ctx.fillText('HexWing · 海克斯僚机', W - padX, 64);
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 11.5px ${fontSans}`;
  ctx.fillText('海斗隐藏分 & 实战数据卡', W - padX, 84);
  ctx.textAlign = 'left';

  // 4. Hero 3-Column Showcase (MMR + Persona + Highlight)
  const mmr = profile.mmrEstimate;
  ctx.fillStyle = palette.inkSub;
  ctx.font = `600 15px ${fontSans}`;
  ctx.fillText('预估海斗隐藏分', padX, 136);

  ctx.fillStyle = palette.ink;
  ctx.font = `700 88px ${fontSerif}`;
  ctx.fillText(mmr ? String(mmr.mmr) : '--', padX - 2, 224);

  const tierText = mmr
    ? `折合段位 ${mmr.equivalentTier} · 约${mmr.percentileText}`
    : '完成对局即可生成精准海斗隐藏分';
  ctx.fillStyle = palette.accentGold;
  ctx.font = `700 20px ${fontSerif}`;
  ctx.fillText(tierText, padX, 266);

  const confCn =
    mmr?.confidence === 'high' ? '高' : mmr?.confidence === 'medium' ? '中' : '初评';
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 12.5px ${fontSans}`;
  ctx.fillText(
    `估值稳定性 ${confCn}   ·   已计入对局截至 ${fmtCutoffTime(profile.updatedAt)}`,
    padX,
    294,
  );

  // Vertical separator
  ctx.beginPath();
  ctx.moveTo(394, 122);
  ctx.lineTo(394, 286);
  ctx.strokeStyle = palette.hairline;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Middle: Hextech Combat Persona (海斗人格)
  const persona = fallbackPersona(profile);
  const px = 418;
  ctx.fillStyle = palette.inkSub;
  ctx.font = `600 13.5px ${fontSans}`;
  ctx.fillText('海斗人格', px, 136);

  ctx.fillStyle = palette.accentGold;
  ctx.fillRect(px, 144, 28, 2);

  ctx.fillStyle = palette.ink;
  ctx.font = `700 44px ${fontSerif}`;
  ctx.fillText(persona.code, px, 192);

  ctx.fillStyle = palette.ink;
  ctx.font = `700 24px ${fontSerif}`;
  ctx.fillText(persona.title, px, 228);

  ctx.fillStyle = palette.inkSub;
  ctx.font = `500 14px ${fontSans}`;
  ctx.fillText(persona.motto, px, 256);

  // Highlight badge on right under splash
  if (highlightChamp && profile.highlightMatch) {
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.inkMuted;
    ctx.font = `600 12.5px ${fontSans}`;
    ctx.fillText(`近期高光`, W - padX, 272);
    ctx.fillStyle = palette.ink;
    ctx.font = `700 15.5px ${fontSerif}`;
    ctx.fillText(
      `${highlightChamp.zhName} · 单局评分 ${profile.highlightMatch.scoreDecimal.toFixed(1)}`,
      W - padX,
      294,
    );
    ctx.textAlign = 'left';
  }

  // 5. Overall Score Strip
  const stripY = 318;
  ctx.beginPath();
  ctx.moveTo(padX, stripY);
  ctx.lineTo(W - padX, stripY);
  ctx.strokeStyle = palette.hairline;
  ctx.stroke();

  const perf = profile.performanceAverages;
  const avgScoreDec =
    perf?.avgPerformanceScoreDecimal ??
    mmr?.performanceScore100 ??
    60;

  ctx.fillStyle = palette.inkSub;
  ctx.font = `500 15px ${fontSans}`;
  ctx.fillText('近期局内表现评分', padX, stripY + 34);

  ctx.fillStyle = palette.ink;
  ctx.font = `700 28px ${fontSerif}`;
  ctx.fillText(avgScoreDec.toFixed(1), padX + 128, stripY + 36);

  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 13px ${fontSans}`;
  ctx.fillText('/ 100', padX + 190, stripY + 35);

  ctx.beginPath();
  ctx.moveTo(padX + 242, stripY + 14);
  ctx.lineTo(padX + 242, stripY + 40);
  ctx.strokeStyle = palette.hairline;
  ctx.stroke();

  ctx.fillStyle = palette.inkSub;
  ctx.font = `600 15px ${fontSans}`;
  ctx.fillText(
    `近 ${primaryStats.games} 局 · ${primaryStats.wins} 胜 ${primaryStats.losses} 负`,
    padX + 260,
    stripY + 34,
  );

  if (mmr?.lobby && mmr.lobby.avgLobbyMmr > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.inkMuted;
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillText(
      `近期同局均分 ${mmr.lobby.avgLobbyMmr.toLocaleString()} · 同局位置 第 ${mmr.lobby.myRankInSamples}/${mmr.lobby.totalSamples}`,
      W - padX,
      stripY + 34,
    );
    ctx.textAlign = 'left';
  }

  ctx.beginPath();
  ctx.moveTo(padX, stripY + 52);
  ctx.lineTo(W - padX, stripY + 52);
  ctx.strokeStyle = palette.hairline;
  ctx.stroke();

  // 6. 8-Column Averages Row (近 N 局均值)
  const avgSecY = stripY + 78;
  ctx.fillStyle = palette.inkSub;
  ctx.font = `600 13.5px ${fontSans}`;
  ctx.fillText(`近 ${perf?.sampleCount ?? primaryStats.games} 局均值`, padX, avgSecY);
  ctx.beginPath();
  ctx.moveTo(padX + 95, avgSecY - 4);
  ctx.lineTo(W - padX, avgSecY - 4);
  ctx.strokeStyle = palette.hairline;
  ctx.stroke();

  const sDelta = perf?.scoreDelta ?? 0;
  const sDeltaStr = `${sDelta >= 0 ? '+' : ''}${sDelta.toFixed(1)}`;
  const convRatioVal =
    perf?.avgDamageConversionRatio ??
    (perf && perf.avgGoldShare > 0.02 ? perf.avgDamageShare / perf.avgGoldShare : 1.0);

  const cols8: Array<{ label: string; value: string; suffix?: string; color?: string }> = [
    { label: '胜率', value: (primaryStats.winRate * 100).toFixed(1), suffix: '%' },
    { label: '场均 KDA', value: (perf?.avgKdaRatio ?? primaryStats.kdaRatio).toFixed(2) },
    {
      label: '伤害占比',
      value: perf ? (perf.avgDamageShare * 100).toFixed(1) : '--',
      suffix: perf ? '%' : '',
    },
    {
      label: '评分变化',
      value: sDeltaStr,
      color: sDelta > 0.1 ? palette.winText : sDelta < -0.1 ? palette.lossText : palette.ink,
    },
    {
      label: '吸收占比',
      value: perf ? (perf.avgDamageTakenShare * 100).toFixed(1) : '--',
      suffix: perf ? '%' : '',
    },
    {
      label: '经济占比',
      value: perf ? (perf.avgGoldShare * 100).toFixed(1) : '--',
      suffix: perf ? '%' : '',
    },
    {
      label: '伤害转化',
      value: perf ? convRatioVal.toFixed(2) : '--',
    },
    {
      label: '参团率',
      value: perf ? (perf.avgKillParticipation * 100).toFixed(1) : '--',
      suffix: perf ? '%' : '',
    },
  ];

  const colSpanW = (W - padX * 2) / 8;
  cols8.forEach((c, idx) => {
    const cx = padX + idx * colSpanW;
    ctx.fillStyle = palette.inkMuted;
    ctx.font = `500 13px ${fontSans}`;
    ctx.fillText(c.label, cx, avgSecY + 30);

    ctx.fillStyle = c.color || palette.ink;
    ctx.font = `700 28px ${fontSerif}`;
    ctx.fillText(c.value, cx, avgSecY + 66);
    if (c.suffix) {
      const vw = ctx.measureText(c.value).width;
      ctx.fillStyle = palette.inkMuted;
      ctx.font = `600 15px ${fontSerif}`;
      ctx.fillText(c.suffix, cx + vw + 2, avgSecY + 65);
    }
  });

  // 7. Recent 5 Matches Visual Table
  const tableTopY = avgSecY + 102;
  const shownWins = shownMatches.filter((m) => m.win).length;
  const shownLosses = shownMatches.length - shownWins;

  ctx.fillStyle = palette.ink;
  ctx.font = `700 14.5px ${fontSans}`;
  ctx.fillText(`近 ${shownMatches.length} 场对局`, padX, tableTopY);
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 13.5px ${fontSans}`;
  ctx.fillText(`${shownWins} 胜 ${shownLosses} 负`, padX + 82, tableTopY);
  ctx.beginPath();
  ctx.moveTo(padX + 154, tableTopY - 4);
  ctx.lineTo(W - padX, tableTopY - 4);
  ctx.strokeStyle = palette.hairline;
  ctx.stroke();

  // Column x-anchors
  const colHeroX = padX + 94;
  const colKdaX = 330;
  const colScoreX = 435;
  const colDmgX = 524;
  const colTankX = 592;
  const colGoldX = 660;
  const colConvX = 728;
  const colItemsX = 784;

  const thY = tableTopY + 26;
  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 12px ${fontSans}`;
  ctx.fillText('英雄', colHeroX, thY);
  ctx.fillText('KDA', colKdaX, thY);
  ctx.fillText('单局评分', colScoreX, thY);
  ctx.fillText('伤害占比', colDmgX, thY);
  ctx.fillText('吸收占比', colTankX, thY);
  ctx.fillText('经济占比', colGoldX, thY);
  ctx.fillText('伤害转化', colConvX, thY);
  ctx.fillText('出装', colItemsX, thY);

  const rarityStyle: Record<AugmentRarity, { fill: string; text: string }> = {
    prismatic: { fill: '#7c3aed', text: '#ffffff' },
    gold: { fill: '#b78628', text: '#ffffff' },
    silver: { fill: '#64748b', text: '#ffffff' },
  };

  for (let i = 0; i < shownMatches.length; i++) {
    const m = shownMatches[i];
    const ry = thY + 14 + i * 96;
    const ch = championMap.get(m.championId);
    const heroImg = ch?.iconUrl
      ? (loadedImageCache.get(proxyImgUrl(ch.iconUrl)) ?? null)
      : null;

    // Left win/loss bar
    ctx.fillStyle = m.win ? palette.winText : palette.lossText;
    ctx.fillRect(padX - 16, ry + 6, 3.5, 76);

    // Win/Loss square stamp
    roundRect(ctx, padX, ry + 14, 30, 30, 5);
    ctx.fillStyle = m.win ? palette.winBg : palette.lossBg;
    ctx.fill();
    ctx.strokeStyle = m.win ? palette.winBorder : palette.lossBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = m.win ? palette.winText : palette.lossText;
    ctx.font = `700 14.5px ${fontSerif}`;
    ctx.fillText(m.win ? '胜' : '负', padX + 7.5, ry + 34);

    // Champion square icon
    drawRoundedImage(ctx, heroImg, padX + 40, ry + 8, 44, 44, 6, palette.imgFallback);

    // Champion Name
    ctx.fillStyle = palette.ink;
    ctx.font = `700 18.5px ${fontSerif}`;
    ctx.fillText(ch?.zhName ?? `#${m.championId}`, colHeroX, ry + 33);

    // KDA
    ctx.fillStyle = palette.ink;
    ctx.font = `600 17px ${fontSerif}`;
    ctx.fillText(`${m.kills} / ${m.deaths} / ${m.assists}`, colKdaX - 12, ry + 33);

    // Decimal Score
    const mScore = m.performanceScoreDecimal ?? m.performanceScore100 ?? 60;
    ctx.fillStyle = mScore >= 78 ? palette.accentGold : palette.ink;
    ctx.font = `700 22px ${fontSerif}`;
    ctx.fillText(mScore.toFixed(1), colScoreX, ry + 34);

    // Shares & Conversion
    ctx.fillStyle = palette.ink;
    ctx.font = `500 15.5px ${fontSerif}`;
    ctx.fillText(
      m.damageShare !== undefined ? `${Math.round(m.damageShare * 100)}%` : '--',
      colDmgX + 6,
      ry + 33,
    );
    ctx.fillText(
      m.damageTakenShare !== undefined ? `${Math.round(m.damageTakenShare * 100)}%` : '--',
      colTankX + 6,
      ry + 33,
    );
    ctx.fillText(
      m.goldShare !== undefined ? `${Math.round(m.goldShare * 100)}%` : '--',
      colGoldX + 6,
      ry + 33,
    );
    const mConv =
      m.damageConversionRatio ??
      (m.damageShare && m.goldShare ? m.damageShare / Math.max(0.05, m.goldShare) : undefined);
    ctx.fillText(mConv !== undefined ? mConv.toFixed(2) : '--', colConvX + 4, ry + 33);

    // 6 Item Icons
    m.items.slice(0, 6).forEach((itemId, idx) => {
      const iUrl = `https://ddragon.leagueoflegends.com/cdn/${ver}/img/item/${itemId}.png`;
      const iImg = loadedImageCache.get(proxyImgUrl(iUrl)) ?? null;
      const ix = colItemsX + idx * 31;
      drawRoundedImage(ctx, iImg, ix, ry + 11, 28, 28, 4, palette.imgFallback);
    });

    // Sub-row: Timestamp + 4 Augment Badges
    const subY = ry + 69;
    ctx.fillStyle = palette.inkMuted;
    ctx.font = `500 12.5px ${fontSans}`;
    const datePart = fmtDateCn(m.gameCreation);
    ctx.fillText(
      `${datePart ? `${datePart} · ` : ''}${fmtDuration(m.gameDuration)}`,
      colHeroX,
      subY,
    );

    const augs = m.augments?.slice(0, 4) ?? [];
    augs.forEach((aug, aIdx) => {
      const ax = 318 + aIdx * 114;
      const rKey: AugmentRarity = aug.rarity || 'gold';
      const rs = rarityStyle[rKey];
      roundRect(ctx, ax, subY - 12, 14, 14, 3);
      ctx.fillStyle = rs.fill;
      ctx.fill();
      ctx.fillStyle = rs.text;
      ctx.font = `800 9.5px ${fontSans}`;
      ctx.fillText(rKey === 'prismatic' ? '彩' : rKey === 'gold' ? '金' : '银', ax + 2.2, subY - 1.5);

      ctx.fillStyle = palette.inkSub;
      ctx.font = `500 12.5px ${fontSans}`;
      ctx.fillText(truncateText(ctx, aug.name, 90), ax + 18, subY);
    });

    // Row divider
    ctx.beginPath();
    ctx.moveTo(padX, ry + 90);
    ctx.lineTo(W - padX, ry + 90);
    ctx.strokeStyle = palette.hairline;
    ctx.stroke();
  }

  // 8. Clean Editorial Footer
  const footY = H - 56;
  ctx.fillStyle = palette.ink;
  ctx.font = `700 13.5px ${fontSans}`;
  ctx.fillText(
    'HexWing 海克斯僚机  ·  免费查海斗隐藏分 / 局内自动识海克斯 / 对战实时十人查分',
    padX,
    footY,
  );

  ctx.fillStyle = palette.inkMuted;
  ctx.font = `500 11.5px ${fontSans}`;
  ctx.fillText(
    '注：基于海克斯大乱斗匹配关系估算；伤害转化 = 伤害占比 ÷ 经济占比；评分变化 = 近半局较前半局表现差值',
    padX,
    footY + 22,
  );

  return canvas;
}

export async function copyPosterCanvasToClipboard(canvas: HTMLCanvasElement): Promise<boolean> {
  const dataUrl = canvas.toDataURL('image/png');

  // 1. Try Electron native OS clipboard endpoint first (100% reliable on Windows/macOS Desktop!)
  try {
    const res = await fetch('/api/clipboard/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl }),
    });
    if (res.ok) {
      const json = (await res.json()) as { ok?: boolean };
      if (json.ok) return true;
    }
  } catch {
    // Fall through to Web Clipboard API
  }

  // 2. Standard browser ClipboardItem fallback
  if (typeof navigator !== 'undefined' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    }
  }
  return false;
}

export function downloadPosterCanvasPng(canvas: HTMLCanvasElement, summonerName: string): void {
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const safeName = (summonerName || '召唤师').replace(/[\\/:*?"<>|#]/g, '_');
  a.href = dataUrl;
  a.download = `HexWing-海斗战绩卡-${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
