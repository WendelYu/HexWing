import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CCHappyHeroData,
  ChampionInfo,
  HeroHexDetail,
  SiteConfig,
} from '../shared/types.js';
import {
  buildRarityTopAugments,
  computeCardBadgeStripLayout,
  computeChampSelectOverlayLayout,
  evaluateRerollAdvice,
  findRankInRarity,
  getVisibleAugmentStages,
  resolveCurrentAugmentStage,
} from '../shared/augmentStages.js';
import {
  buildPlaystyleOptions,
  cyclePlaystyleIndex,
  getItemExclusionGroups,
  getNextLevelSkillHint,
  isFatedWeaponActive,
  normalizeBaseItemId,
  resolveActivePlaystyleIndex,
  resolveVerifiedSkills,
  selectFatedWeaponRecommendations,
} from '../shared/buildGuides.js';
import { evaluateSummonerSpellReminder } from '../shared/summonerSpells.js';
import {
  isSameRegion,
  normalizePlatformId,
  normalizeRiotIdQuery,
  resolveRegionInfo,
} from '../shared/regions.js';
import { buildSiteUrl, toKebabSlug, validateUrlTemplate } from '../shared/urlBuilder.js';
import {
  buildAutoOcrWorkerScript,
  buildCheckOcrScript,
  buildSingleShotOcrScript,
  writeTempPowerShellScript,
  ZH_OCR_INSTALL_COMMAND,
} from '../electron/augmentOcr.js';
import { resolveDesktopDataDir } from '../electron/dataDir.js';
import {
  computeOptimalWindowBounds,
  resolveStartupWindowState,
} from '../electron/windowBounds.js';
import { buildAramHexMirrorBases } from '../server/aramhexFetch.js';
import {
  matchAugmentChoices,
  selectBestGuideForAugments,
  similarityScore,
} from '../server/augmentMatcher.js';
import { CCHappyStore, decodeNuxtPayload } from '../server/cchappy.js';
import { ChampionRegistry } from '../server/champions.js';
import { cleanRiotRichText } from '../server/ddragonMeta.js';
import {
  computeAugmentTier,
  computeItemRecommendationScore,
  extractCompactBootsAndStarters,
  HexDataStore,
} from '../server/hexData.js';
import { HotkeyStore, validateHotkeyAccelerator } from '../server/hotkeys.js';
import { LayoutStore } from '../server/layouts.js';
import { LocalDataManager } from '../server/localData.js';
import { DiagnosticLogger, redactSecrets } from '../server/logger.js';
import { parseLcuCommandLine, parseLockfile } from '../server/lol/lcu.js';
import { parseOpggAramPayload } from '../server/opgg.js';
import { SavedAccountStore } from '../server/savedAccounts.js';
import { parseRichGuideNote } from '../web/src/components/RichGuideNote.js';
import {
  buildMatchDetail,
  buildRecentLiveBattleFromDetail,
  buildSummonerProfile,
  computeHextechPersona,
  enrichProfileWithMatchDetails,
  estimateHiddenMmr,
  estimatePlayerMmrFromHistoryAndRank,
  isHextechAramGame,
  parseRankedStats,
  SummonerStatsStore,
} from '../server/summonerStats.js';
import { classifyAugmentScreenColors, rgbToHsv } from '../server/rarityClassifier.js';
import { LiveStateManager } from '../server/state.js';
import { startHexWingServer } from '../server/index.js';
import { buildInstallerDownloadUrls, compareSemver } from '../server/updater.js';

const SAMPLE_CHAMPIONS: ChampionInfo[] = [
  {
    id: 901,
    alias: 'Smolder',
    slug: 'smolder',
    kebab: 'smolder',
    zhName: '斯莫德',
    zhTitle: '炽炎雏龙',
    iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/Smolder.png',
  },
  {
    id: 62,
    alias: 'MonkeyKing',
    slug: 'monkeyking',
    kebab: 'monkey-king',
    zhName: '孙悟空',
    zhTitle: '齐天大圣',
    iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/MonkeyKing.png',
  },
  {
    id: 136,
    alias: 'AurelionSol',
    slug: 'aurelionsol',
    kebab: 'aurelion-sol',
    zhName: '奥瑞利安·索尔',
    zhTitle: '铸星龙王',
    iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/AurelionSol.png',
  },
];

test('toKebabSlug handles multi-word and uppercase aliases', () => {
  assert.equal(toKebabSlug('Smolder'), 'smolder');
  assert.equal(toKebabSlug('AurelionSol'), 'aurelion-sol');
  assert.equal(toKebabSlug('KSante'), 'k-sante');
  assert.equal(toKebabSlug('LeeSin'), 'lee-sin');
});

test('validateUrlTemplate blocks unsafe schemes and accepts http/https', () => {
  assert.equal(validateUrlTemplate('').ok, false);
  assert.equal(validateUrlTemplate('javascript:alert(1)').ok, false);
  assert.equal(validateUrlTemplate('data:text/html,hi').ok, false);
  assert.equal(validateUrlTemplate('https://cchappy.top/heroes/{slug}').ok, true);
  assert.equal(validateUrlTemplate('http://localhost:8080/hero/{id}').ok, true);
});

test('buildSiteUrl formats placeholders and respects slugOverrides', () => {
  const cchappy: SiteConfig = {
    id: 'cchappy',
    name: 'CCHappy',
    urlTemplate: 'https://cchappy.top/heroes/{slug}',
    mode: 'iframe',
    enabled: true,
  };
  assert.equal(buildSiteUrl(cchappy, SAMPLE_CHAMPIONS[0]), 'https://cchappy.top/heroes/smolder');
  assert.equal(buildSiteUrl(cchappy, SAMPLE_CHAMPIONS[1]), 'https://cchappy.top/heroes/monkeyking');

  const customWithOverride: SiteConfig = {
    id: 'custom',
    name: 'Custom',
    urlTemplate: 'https://example.com/{slug}/{alias}/{kebab}/{id}/{zhName}',
    mode: 'external',
    enabled: true,
    slugOverrides: { MonkeyKing: 'wukong' },
  };
  assert.equal(
    buildSiteUrl(customWithOverride, SAMPLE_CHAMPIONS[1]),
    `https://example.com/wukong/MonkeyKing/wukong/62/${encodeURIComponent('孙悟空')}`,
  );
});

test('parseLcuCommandLine and parseLockfile extract port and token across OS formats', () => {
  const winQuoted =
    '"C:\\WeGameApps\\英雄联盟\\LeagueClient\\LeagueClientUx.exe" "--app-port=54321" "--remoting-auth-token=abc_XYZ-123"';
  assert.deepEqual(parseLcuCommandLine(winQuoted), { port: 54321, token: 'abc_XYZ-123' });

  const macCmd =
    '/Applications/League of Legends.app/Contents/LoL/LeagueClientUx --riotclient-app-port=11111 --app-port=61234 --remoting-auth-token=Token99';
  assert.deepEqual(parseLcuCommandLine(macCmd), { port: 61234, token: 'Token99' });

  assert.deepEqual(parseLockfile('LeagueClient:9999:51234:my-Secret_01:https'), {
    port: 51234,
    token: 'my-Secret_01',
  });
  assert.equal(parseLockfile('invalid'), null);
});

test('ChampionRegistry.resolveLivePlayer resolves rawChampionName and Chinese fallbacks', () => {
  const registry = new ChampionRegistry(SAMPLE_CHAMPIONS);
  assert.equal(registry.resolveLivePlayer('game_character_displayname_Smolder', '斯莫德')?.id, 901);
  assert.equal(registry.resolveLivePlayer('game_character_displayname_MonkeyKing')?.id, 62);
  assert.equal(registry.resolveLivePlayer(undefined, '斯莫德')?.id, 901);
  assert.equal(registry.resolveLivePlayer(undefined, '炽炎雏龙')?.id, 901);
  assert.equal(registry.resolveLivePlayer('unknown', '不存在'), undefined);
});

test('LiveStateManager enforces priority InGame > ChampSelect > Idle and deduplicates', () => {
  const manager = new LiveStateManager();
  let notifications = 0;
  manager.subscribe(() => {
    notifications += 1;
  });

  manager.updateLcu({
    connected: true,
    gameflowPhase: 'ChampSelect',
    queueId: 2400,
    currentChampionId: 901,
    benchChampionIds: [62, 136],
    allyChampionIds: [157],
  });
  assert.equal(manager.getState().phase, 'ChampSelect');
  assert.equal(manager.getState().currentChampionId, 901);
  assert.equal(notifications, 1);

  // Identical snapshot must not emit duplicate update
  manager.updateLcu({
    connected: true,
    gameflowPhase: 'ChampSelect',
    queueId: 2400,
    currentChampionId: 901,
    benchChampionIds: [62, 136],
    allyChampionIds: [157],
  });
  assert.equal(notifications, 1);

  // InGame overrides ChampSelect
  manager.updateLiveClient({
    connected: true,
    currentChampionId: 62,
    allyChampionIds: [901],
    enemyChampionIds: [136],
  });
  assert.equal(manager.getState().phase, 'InGame');
  assert.equal(manager.getState().currentChampionId, 62);

  // Leaving LiveClient while LCU ChampSelect active restores ChampSelect
  manager.updateLiveClient({
    connected: false,
    currentChampionId: null,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  assert.equal(manager.getState().phase, 'ChampSelect');
  assert.equal(manager.getState().currentChampionId, 901);
});

test('compareSemver orders versions accurately across v-prefix and multi-digit segments', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('v1.0.1', '1.0.0') > 0, true);
  assert.equal(compareSemver('1.10.0', '1.2.0') > 0, true);
  assert.equal(compareSemver('1.0.0', '2.0.0') < 0, true);
  assert.equal(compareSemver('v1.2.0-beta.1', '1.2.0'), 0);
});

function makeBgraFrame(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number],
): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fill(x, y);
      const idx = (y * width + x) * 4;
      buf[idx] = b;
      buf[idx + 1] = g;
      buf[idx + 2] = r;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

test('rgbToHsv and classifyAugmentScreenColors detect prismatic, gold, silver, and reject noise', () => {
  const goldHsv = rgbToHsv(240, 185, 45);
  assert.ok(goldHsv.h >= 28 && goldHsv.h <= 56 && goldHsv.s >= 0.45);

  const w = 320;
  const h = 180;
  const inAnyCardX = (nx: number) =>
    (nx >= 0.18 && nx <= 0.36) || (nx >= 0.41 && nx <= 0.59) || (nx >= 0.64 && nx <= 0.82);

  const prismaticFrame = makeBgraFrame(w, h, (x, y) => {
    const nx = x / w;
    const ny = y / h;
    if (inAnyCardX(nx) && ((ny >= 0.16 && ny <= 0.35) || (ny >= 0.68 && ny <= 0.8))) {
      return x % 2 === 0 ? [190, 75, 235] : [30, 210, 230];
    }
    return [18, 22, 32];
  });
  assert.equal(classifyAugmentScreenColors(prismaticFrame, w, h), 'prismatic');

  const goldFrame = makeBgraFrame(w, h, (x, y) => {
    const nx = x / w;
    const ny = y / h;
    if (inAnyCardX(nx) && ((ny >= 0.16 && ny <= 0.35) || (ny >= 0.68 && ny <= 0.8))) {
      return [235, 180, 42];
    }
    return [18, 22, 32];
  });
  assert.equal(classifyAugmentScreenColors(goldFrame, w, h), 'gold');

  const silverFrame = makeBgraFrame(w, h, (x, y) => {
    const nx = x / w;
    const ny = y / h;
    if (inAnyCardX(nx) && ((ny >= 0.16 && ny <= 0.35) || (ny >= 0.68 && ny <= 0.8))) {
      return [195, 205, 220];
    }
    return [18, 22, 32];
  });
  assert.equal(classifyAugmentScreenColors(silverFrame, w, h), 'silver');

  const noiseFrame = makeBgraFrame(w, h, () => [45, 95, 65]);
  assert.equal(classifyAugmentScreenColors(noiseFrame, w, h), null);
});

test('LiveStateManager tracks activeRarity, autoDetect flag, and resets rarity on Idle', () => {
  const manager = new LiveStateManager(true);
  assert.equal(manager.getState().rarityAutoDetectEnabled, true);

  manager.updateLiveClient({
    connected: true,
    currentChampionId: 901,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  manager.setRarity('prismatic', 'screen');
  assert.equal(manager.getState().activeRarity, 'prismatic');
  assert.equal(manager.getState().raritySource, 'screen');

  manager.setRarityAutoDetectEnabled(false);
  assert.equal(manager.getState().rarityAutoDetectEnabled, false);

  manager.updateLiveClient({
    connected: false,
    currentChampionId: null,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  assert.equal(manager.getState().phase, 'Idle');
  assert.equal(manager.getState().activeRarity, null);
  assert.equal(manager.getState().raritySource, 'none');
});

test('computeAugmentTier maps win-rate deltas to S+/S/A/B/C tiers', () => {
  assert.equal(computeAugmentTier(0.05), 'S+');
  assert.equal(computeAugmentTier(0.04), 'S+');
  assert.equal(computeAugmentTier(0.025), 'S');
  assert.equal(computeAugmentTier(0.02), 'S');
  assert.equal(computeAugmentTier(0.005), 'A');
  assert.equal(computeAugmentTier(0), 'A');
  assert.equal(computeAugmentTier(-0.015), 'B');
  assert.equal(computeAugmentTier(-0.025), 'B');
  assert.equal(computeAugmentTier(-0.03), 'C');
});

test('decodeNuxtPayload resolves flat-index objects, ShallowReactive wrappers, and missing indices', () => {
  const raw = [
    { data: 1, missing: -1 },
    ['ShallowReactive', 2],
    { hero: 3 },
    { name: 4, guides: 5 },
    'Smolder',
    [6],
    { title: 7 },
    '常规出装',
  ];
  const decoded = decodeNuxtPayload(raw) as {
    missing: unknown;
    data: { hero: { name: string; guides: Array<{ title: string }> } };
  };
  assert.equal(decoded.missing, undefined);
  assert.equal(decoded.data.hero.name, 'Smolder');
  assert.equal(decoded.data.hero.guides[0].title, '常规出装');
});

test('LayoutStore clamps colSpan/heightPx/scale and persists portrait/landscape layouts', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-layout-test-'));
  try {
    const store = new LayoutStore(dir);
    await store.init();
    const initial = store.getAll();
    assert.ok(initial.portrait.length > 0);
    assert.ok(initial.landscape.length > 0);

    const saved = await store.save({
      portrait: [
        { id: 'w1', type: 'hero-banner', colSpan: 99, heightPx: 40, scale: 3.5 },
        { id: 'w2', type: 'cchappy-build', colSpan: 1, heightPx: 2000, scale: 0.2 },
      ],
    });
    assert.equal(saved.portrait[0].colSpan, 12);
    assert.equal(saved.portrait[0].heightPx, 110);
    assert.equal(saved.portrait[0].scale, 1.4);
    assert.equal(saved.portrait[1].colSpan, 3);
    assert.equal(saved.portrait[1].heightPx, 800);
    assert.equal(saved.portrait[1].scale, 0.7);

    const reloaded = new LayoutStore(dir);
    await reloaded.init();
    assert.equal(reloaded.getAll().portrait.length, 2);
    assert.equal(reloaded.getAll().portrait[0].id, 'w1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('matchAugmentChoices fuzzily matches OCR lines, assigns slots, and recommends best winrate', () => {
  const aramhex: HeroHexDetail = {
    championId: 901,
    patch: '16.23',
    heroWinRate: 0.498,
    augments: {
      prismatic: [
        {
          id: '1048',
          name: '珠光护手',
          rarity: 'prismatic',
          winRate: 0.562,
          delta: 0.064,
          games: 18000,
          lowSample: false,
          tier: 'S+',
          isMustPick: true,
          isTrap: false,
        },
        {
          id: '1134',
          name: '亮出你的剑',
          rarity: 'prismatic',
          winRate: 0.431,
          delta: -0.067,
          games: 4200,
          lowSample: false,
          tier: 'C',
          isMustPick: false,
          isTrap: true,
        },
        {
          id: '1004',
          name: '回归基本功',
          rarity: 'prismatic',
          winRate: 0.531,
          delta: 0.033,
          games: 9500,
          lowSample: false,
          tier: 'S',
          isMustPick: false,
          isTrap: false,
        },
      ],
      gold: [],
      silver: [],
    },
    coreBuilds: [],
    spells: [],
    topItems: [],
  };

  const cchappy: CCHappyHeroData = {
    championId: 'Smolder',
    slug: 'smolder',
    guides: [
      {
        id: 'g1',
        name: '常规出装',
        startingItems: [],
        summonerSpells: [],
        coreItems: [],
        optionalItems: [],
        prismaticAugments: [
          {
            id: 1048,
            name: '珠光护手',
            iconUrl: '',
            rarity: 'prismatic',
            isMustPick: true,
            gameplay: '技能暴击核心',
          },
        ],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [
          {
            id: 1134,
            name: '亮出你的剑',
            iconUrl: '',
            rarity: 'prismatic',
            description: '变近战掉射程陷阱',
          },
        ],
      },
      {
        id: 'g2',
        name: '技能流',
        startingItems: [],
        summonerSpells: [],
        coreItems: [],
        optionalItems: [],
        prismaticAugments: [
          { id: 1004, name: '回归基本功', iconUrl: '', rarity: 'prismatic' },
        ],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
    ],
  };

  const { choices, inferredRarity } = matchAugmentChoices(
    [
      { text: '亮出你的剑', cx: 0.24 },
      { text: '珠光护干', cx: 0.5 }, // 1-char OCR typo
      { text: '回归基本功', cx: 0.76 },
    ],
    aramhex,
    cchappy,
  );

  assert.equal(inferredRarity, 'prismatic');
  assert.equal(choices.length, 3);
  assert.equal(choices[0].slot, 0);
  assert.equal(choices[0].isTrap, true);
  assert.equal(choices[1].slot, 1);
  assert.equal(choices[1].name, '珠光护手');
  assert.equal(choices[1].recommended, true);
  assert.equal(choices[1].cchappyNote, '技能暴击核心');
  assert.equal(choices[2].recommended, false);

  assert.equal(selectBestGuideForAugments(cchappy, ['1004']), 1);
  assert.equal(selectBestGuideForAugments(cchappy, ['1048']), 0);
});

test('LiveStateManager tracks detectedChoices, pickedAugmentIds, and resets on champion change', () => {
  const manager = new LiveStateManager(false, true);
  assert.equal(manager.getState().overlayVisible, true);

  manager.updateLiveClient({
    connected: true,
    currentChampionId: 901,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  manager.setDetectedChoices(
    [
      {
        slot: 0,
        augmentId: '1048',
        name: '珠光护手',
        rarity: 'prismatic',
        rawText: '珠光护手',
        confidence: 1,
        winRate: 0.56,
        recommended: true,
        reason: '推荐首选 56.0%',
      },
    ],
    'prismatic',
    'screen',
  );
  assert.equal(manager.getState().detectedChoices.length, 1);
  assert.equal(manager.getState().activeRarity, 'prismatic');

  manager.addPickedAugment('1048');
  assert.deepEqual(manager.getState().pickedAugmentIds, ['1048']);
  assert.equal(manager.getState().detectedChoices.length, 0);

  // Switching champion clears per-match picked augments
  manager.updateLiveClient({
    connected: true,
    currentChampionId: 62,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  assert.deepEqual(manager.getState().pickedAugmentIds, []);
  assert.equal(manager.getState().activeRarity, null);
});

test('LiveStateManager manages selectedGuideIndex, autoOcrEnabled, ocrStatus, and clears auto choices', () => {
  const manager = new LiveStateManager(false, true, true, { platform: 'win32', ready: true });
  assert.equal(manager.getState().autoOcrEnabled, true);
  assert.equal(manager.getState().ocrStatus.ready, true);
  assert.equal(manager.getState().selectedGuideIndex, null);

  manager.updateLiveClient({
    connected: true,
    currentChampionId: 901,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  manager.setSelectedGuideIndex(2);
  assert.equal(manager.getState().selectedGuideIndex, 2);

  manager.setDetectedChoices(
    [
      {
        slot: 0,
        augmentId: '1048',
        name: '珠光护手',
        rarity: 'prismatic',
        rawText: '珠光护手',
        confidence: 0.95,
        winRate: 0.56,
        recommended: true,
        reason: '推荐首选 56.0%',
      },
    ],
    'prismatic',
    'screen',
  );
  manager.clearAutoDetectedChoices();
  assert.equal(manager.getState().detectedChoices.length, 0);

  // Manually-locked choices remain untouched by auto-close
  manager.setDetectedChoices(
    [
      {
        slot: 0,
        augmentId: '1048',
        name: '珠光护手',
        rarity: 'prismatic',
        rawText: '珠光护手',
        confidence: 1,
        winRate: 0.56,
        recommended: true,
        reason: '推荐首选 56.0%',
      },
    ],
    'prismatic',
    'manual',
  );
  manager.clearAutoDetectedChoices();
  assert.equal(manager.getState().detectedChoices.length, 1);

  manager.addPickedAugment('1048');
  assert.equal(manager.getState().selectedGuideIndex, null);

  manager.setAutoOcrEnabled(false);
  manager.setOcrStatus({ ready: false, error: 'missing' });
  assert.equal(manager.getState().autoOcrEnabled, false);
  assert.equal(manager.getState().ocrStatus.ready, false);
  assert.equal(manager.getState().ocrStatus.error, 'missing');
});

test('buildPlaystyleOptions and cycling unify CCHappy guides with AramHex core builds', () => {
  const cchappy: CCHappyHeroData = {
    championId: 'Smolder',
    slug: 'smolder',
    guides: [
      {
        id: 'g1',
        name: '常规暴击',
        primarySkill: 'Q',
        secondarySkill: 'W',
        startingItems: [],
        summonerSpells: [],
        coreItems: [{ id: 3508, name: '吸蓝刀', iconUrl: 'https://example.com/3508.png' }],
        optionalItems: [],
        prismaticAugments: [
          { id: 1048, name: '珠光护手', iconUrl: '', rarity: 'prismatic' },
        ],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
      {
        id: 'g2',
        name: '技能灼烧',
        primarySkill: 'W',
        secondarySkill: 'E',
        startingItems: [],
        summonerSpells: [],
        coreItems: [{ id: 6653, name: '大面具', iconUrl: 'https://example.com/6653.png' }],
        optionalItems: [],
        prismaticAugments: [
          { id: 1004, name: '回归基本功', iconUrl: '', rarity: 'prismatic' },
        ],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
    ],
  };

  const aramhex: HeroHexDetail = {
    championId: 901,
    patch: '16.23',
    augments: { prismatic: [], gold: [], silver: [] },
    coreBuilds: [
      {
        items: [{ id: '3031', name: '无尽之刃', iconUrl: 'https://example.com/3031.png' }],
        winRate: 0.548,
        pickRate: 0.31,
        games: 1200,
      },
    ],
    spells: [],
    topItems: [],
  };

  const options = buildPlaystyleOptions(aramhex, cchappy);
  assert.equal(options.length, 3);
  assert.equal(options[0].name, '常规暴击');
  assert.equal(options[2].name, '高胜率核心 #1 (54.8%)');
  assert.equal(resolveActivePlaystyleIndex(options, null, ['1004']), 1);
  assert.equal(resolveActivePlaystyleIndex(options, 2, ['1004']), 2);
  assert.equal(cyclePlaystyleIndex(3, 2, 1), 0);
  assert.equal(cyclePlaystyleIndex(3, 0, -1), 2);
});

test('PowerShell WinRT OCR scripts include Hexsight/AramHex dual-pass projections and zero-FPS guards', () => {
  const check = buildCheckOcrScript();
  const single = buildSingleShotOcrScript();
  const worker = buildAutoOcrWorkerScript();

  for (const script of [check, single, worker]) {
    assert.ok(script.includes('[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]'));
    assert.ok(script.includes('[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]'));
    assert.ok(script.includes('AvailableRecognizerLanguages'));
    assert.ok(script.includes("'IAsyncOperation' + [char]96 + '1'"));
  }
  assert.ok(single.includes('FindWindowW'));
  assert.ok(single.includes('RiotWindowClass'));
  assert.ok(single.includes('SetProcessDpiAwareness'));
  assert.ok(single.includes('HighQualityBicubic'));
  assert.ok(single.includes('Invoke-HexWingDualPassOcr'));
  assert.ok(worker.includes('BelowNormal'));
  assert.ok(worker.includes('AnalyzeTitleBand'));
  assert.ok(worker.includes('meanLuma'));
  assert.ok(worker.includes('heartbeat'));
  assert.ok(worker.includes('auto_ocr'));
  assert.ok(!worker.includes('ReadLineAsync'));
  assert.ok(worker.includes('HexWingStdinQueue'));
  assert.ok(worker.includes('WaitForCommand'));
  assert.ok(worker.includes('Emit-WorkerJson'));
  assert.ok(worker.includes('CreateHighContrastInverted'));
  assert.ok(worker.includes('MaskOverlayWindow'));
  assert.ok(worker.includes('HexWing Card Badges'));
  assert.ok(worker.includes('IsGameStrictlyForeground'));
  assert.ok(worker.includes('IsBandOccludedByHexWingWindow'));
  assert.ok(worker.includes('IsCaptureClean'));
  assert.ok(!worker.includes('IsGameOrOverlayForeground'));
  assert.ok(!worker.includes('p.ProcessName.IndexOf("HexWing"'));
  assert.ok(worker.includes('GetWindowRect'));
  assert.ok(worker.includes('RequireForeground'));
  assert.ok(worker.includes("if ($c -eq 'BURST')"));
  assert.ok(worker.includes('0.370'));
  assert.ok(worker.includes('0.375'));
  assert.ok(worker.includes('0.715'));
  assert.ok(worker.includes('activeCols4'));
  assert.ok(worker.includes('layoutHint'));
  assert.ok(worker.includes('titleCjkMatches'));
  assert.ok(worker.includes('复原力'));
  assert.ok(worker.includes('-0.513'));
  assert.ok(worker.includes('0.513'));
  assert.ok(ZH_OCR_INSTALL_COMMAND.includes('Language.OCR~~~zh-CN~0.0.1.0'));
});

test('validateHotkeyAccelerator rejects F-keys/bare keys and HotkeyStore persists safe combos', async () => {
  assert.equal(validateHotkeyAccelerator('F2').ok, false);
  assert.equal(validateHotkeyAccelerator('F3').ok, false);
  assert.equal(validateHotkeyAccelerator('Alt+F4').ok, false);
  assert.equal(validateHotkeyAccelerator('Q').ok, false);
  assert.equal(validateHotkeyAccelerator('Shift+Q').ok, false);

  const okAlt = validateHotkeyAccelerator('alt+q');
  assert.equal(okAlt.ok, true);
  if (okAlt.ok) assert.equal(okAlt.normalized, 'Alt+Q');

  const okCtrlShift = validateHotkeyAccelerator('ctrl+shift+e');
  assert.equal(okCtrlShift.ok, true);
  if (okCtrlShift.ok) assert.equal(okCtrlShift.normalized, 'Ctrl+Shift+E');

  const dir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-hk-test-'));
  try {
    const store = new HotkeyStore(dir);
    await store.init();
    assert.equal(store.getAll().scanAugments, 'Alt+Q');
    assert.equal(store.getAll().cycleBuild, 'Alt+E');

    const saved = await store.save({ scanAugments: 'Ctrl+Shift+Q', cycleBuild: 'Alt+C' });
    assert.equal(saved.scanAugments, 'Ctrl+Shift+Q');
    assert.equal(saved.cycleBuild, 'Alt+C');

    await assert.rejects(() => store.save({ scanAugments: 'Alt+H', toggleOverlay: 'Alt+H' }));

    const reloaded = new HotkeyStore(dir);
    await reloaded.init();
    assert.equal(reloaded.getAll().scanAugments, 'Ctrl+Shift+Q');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('matchAugmentChoices folds traditional OCR text, uses AramHex aliases, and supports global augment dictionary', () => {
  const globalAugments = [
    { id: '1048', name: '珠光护手', rarity: 'prismatic' as const },
    { id: '1026', name: '别眨眼', rarity: 'prismatic' as const },
    { id: '1420', name: '奏鸣曲', rarity: 'prismatic' as const },
  ];

  const { choices, inferredRarity } = matchAugmentChoices(
    [
      { text: '珠光護手', cx: 0.31, cy: 0.42, slotHint: 0 }, // Traditional chars
      { text: '别乏眼', cx: 0.5, cy: 0.42, slotHint: 1 }, // AramHex OCR alias
      { text: '奏呜曲', cx: 0.69, cy: 0.42, slotHint: 2 }, // AramHex OCR alias
    ],
    null,
    null,
    { allAugments: globalAugments },
  );

  assert.equal(inferredRarity, 'prismatic');
  assert.equal(choices.length, 3);
  assert.equal(choices[0].name, '珠光护手');
  assert.equal(choices[1].name, '别眨眼');
  assert.equal(choices[2].name, '奏鸣曲');
});

test('LiveStateManager preserves InGame via LCU InProgress/GameStart before LiveClient connects', () => {
  const manager = new LiveStateManager();
  manager.updateLcu({
    connected: true,
    gameflowPhase: 'InProgress',
    queueId: 2400,
    currentChampionId: 901,
    benchChampionIds: [],
    allyChampionIds: [62],
  });
  assert.equal(manager.getState().phase, 'InGame');
  assert.equal(manager.getState().source, 'lcu');
  assert.equal(manager.getState().currentChampionId, 901);

  const registry = new ChampionRegistry(SAMPLE_CHAMPIONS);
  assert.equal(registry.resolveLivePlayer('game_character_displayname_Wukong')?.id, 62);
  assert.equal(registry.resolveLivePlayer(undefined, '奥瑞利安 索尔')?.id, 136);
});

test('writeTempPowerShellScript writes UTF-8 BOM file avoiding 32KB EncodedCommand overflow', () => {
  const workerScript = buildAutoOcrWorkerScript();
  const scriptPath = writeTempPowerShellScript('test-worker', workerScript);
  try {
    assert.ok(scriptPath.endsWith('.ps1'));
    const rawBuf = readFileSync(scriptPath);
    assert.equal(rawBuf[0], 0xef);
    assert.equal(rawBuf[1], 0xbb);
    assert.equal(rawBuf[2], 0xbf);
    assert.ok(rawBuf.toString('utf8').includes('Invoke-HexWingDualPassOcr'));
    assert.equal(writeTempPowerShellScript('test-worker', workerScript), scriptPath);
  } finally {
    rmSync(scriptPath, { force: true });
  }
});

test('similarityScore handles 1-char OCR typos on 3-char Chinese augment names', () => {
  assert.ok(similarityScore('别贬眼', '别眨眼') >= 0.58);
  assert.ok(similarityScore('回归基本切', '回归基本功') >= 0.72);
});

test('DiagnosticLogger redacts credentials, persists logs, exports snapshot, and clears cleanly', async () => {
  const masked = redactSecrets(
    'cmd --remoting-auth-token=MySuperSecret123 Basic abcdef123456== https://riot:SecretPass99@127.0.0.1:54321',
  );
  assert.ok(!masked.includes('MySuperSecret123'));
  assert.ok(!masked.includes('abcdef123456=='));
  assert.ok(!masked.includes('SecretPass99'));
  assert.ok(masked.includes('[REDACTED]'));

  const dir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-log-test-'));
  try {
    const logger = new DiagnosticLogger();
    logger.init(dir, { appVersion: '1.6.3' });
    logger.info('OCR', '测试抓图心跳', { meanLuma: 42, tokenLeak: 'riot:Hidden99@127.0.0.1:1234' });
    assert.ok(logger.getRecent(10).some((l) => l.includes('测试抓图心跳') && !l.includes('Hidden99')));

    const exported = await logger.buildExportText({ phase: 'InGame', currentChampionId: 901 });
    assert.ok(exported.includes('HexWing 诊断日志导出'));
    assert.ok(exported.includes('"currentChampionId": 901'));
    assert.ok(exported.includes('测试抓图心跳'));
    assert.ok(!exported.includes('Hidden99'));

    await logger.clear();
    assert.equal(logger.getRecent(10).length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveCurrentAugmentStage, buildRarityTopAugments, and evaluateRerollAdvice compute Top 20 and reroll hints', () => {
  assert.equal(resolveCurrentAugmentStage(3, 0), 1);
  assert.equal(resolveCurrentAugmentStage(7, 1), 2);
  assert.equal(resolveCurrentAugmentStage(11, 2), 3);
  assert.equal(resolveCurrentAugmentStage(15, 3), 4);
  assert.equal(resolveCurrentAugmentStage(null, 0), 1);
  assert.equal(resolveCurrentAugmentStage(null, 2), 3);

  const syntheticGold = Array.from({ length: 25 }, (_, i) => ({
    id: String(2000 + i),
    name: `金色海克斯${i + 1}`,
    rarity: 'gold' as const,
    winRate: 0.62 - i * 0.005 + (i === 24 ? 0.25 : 0),
    delta: 0.12 - i * 0.005,
    games: 1000 - i * 10,
    lowSample: i === 24,
    tier: (i < 4 ? 'S+' : i < 10 ? 'S' : 'A') as 'S+' | 'S' | 'A',
    isMustPick: i < 4,
    isTrap: false,
  }));

  const detail: HeroHexDetail = {
    championId: 121,
    patch: '16.23',
    heroWinRate: 0.5,
    augments: {
      prismatic: [],
      gold: syntheticGold,
      silver: [],
    },
    coreBuilds: [],
    spells: [],
    topItems: [],
  };

  const top20 = buildRarityTopAugments(detail, 'gold', 20);
  assert.equal(top20.length, 20);
  assert.equal(top20[0].id, '2000');
  assert.equal(top20[19].id, '2019');
  assert.ok(!top20.some((a) => a.id === '2024'));

  assert.deepEqual(findRankInRarity(detail, 'gold', '2002'), { rank: 3, poolSize: 25 });
  assert.deepEqual(findRankInRarity(detail, 'gold', '2024'), { rank: 25, poolSize: 25 });

  const makeChoice = (idx: number, rank?: number) => ({
    slot: 0 as const,
    augmentId: String(2000 + idx),
    name: `金色海克斯${idx + 1}`,
    rarity: 'gold' as const,
    rawText: `金色海克斯${idx + 1}`,
    confidence: 0.99,
    winRate: 0.55,
    rankInRarity: rank,
    rarityPoolSize: 25,
    recommended: idx === 0,
    reason: '',
  });

  assert.equal(evaluateRerollAdvice([makeChoice(2, 3), makeChoice(21, 22)], detail, 'gold').verdict, 'keep-great');
  assert.equal(evaluateRerollAdvice([makeChoice(7, 8), makeChoice(21, 22)], detail, 'gold').verdict, 'keep-good');
  assert.equal(evaluateRerollAdvice([makeChoice(15, 16), makeChoice(21, 22)], detail, 'gold').verdict, 'borderline');
  assert.equal(evaluateRerollAdvice([makeChoice(20, 21), makeChoice(22, 23)], detail, 'gold').verdict, 'reroll');
});

test('matchAugmentChoices attaches rankInRarity and LiveStateManager tracks per-stage rarities', () => {
  const detail: HeroHexDetail = {
    championId: 901,
    patch: '16.23',
    heroWinRate: 0.51,
    augments: {
      prismatic: [
        {
          id: '1001',
          name: '珠光护手',
          rarity: 'prismatic',
          winRate: 0.58,
          delta: 0.07,
          games: 5000,
          lowSample: false,
          tier: 'S+',
          isMustPick: true,
          isTrap: false,
        },
        {
          id: '1002',
          name: '秘术冲拳',
          rarity: 'prismatic',
          winRate: 0.54,
          delta: 0.03,
          games: 4200,
          lowSample: false,
          tier: 'S',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '1003',
          name: '歌利亚巨人',
          rarity: 'prismatic',
          winRate: 0.49,
          delta: -0.02,
          games: 3100,
          lowSample: false,
          tier: 'B',
          isMustPick: false,
          isTrap: false,
        },
      ],
      gold: [],
      silver: [],
    },
    coreBuilds: [],
    spells: [],
    topItems: [],
  };

  const { choices, inferredRarity } = matchAugmentChoices(
    [
      { text: '歌利亚巨人', cx: 0.25 },
      { text: '珠光护手', cx: 0.5 },
      { text: '秘术冲拳', cx: 0.75 },
    ],
    detail,
    null,
  );
  assert.equal(inferredRarity, 'prismatic');
  const jeweled = choices.find((c) => c.augmentId === '1001');
  assert.equal(jeweled?.rankInRarity, 1);
  assert.equal(jeweled?.rarityPoolSize, 3);

  const manager = new LiveStateManager();
  manager.updateLiveClient({
    connected: true,
    currentChampionId: 901,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 3,
    gameTime: 60,
  });
  assert.equal(manager.getState().currentStage, 1);
  manager.setDetectedChoices(choices, 'prismatic', 'screen');
  assert.equal(manager.getState().stageRarities[1], 'prismatic');

  manager.updateLiveClient({
    connected: true,
    currentChampionId: 901,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 7,
    gameTime: 360,
  });
  assert.equal(manager.getState().currentStage, 2);
  manager.setRarity('gold', 'manual', 2);
  assert.equal(manager.getState().stageRarities[1], 'prismatic');
  assert.equal(manager.getState().stageRarities[2], 'gold');

  // Switching champion resets stageRarities
  manager.updateLiveClient({
    connected: true,
    currentChampionId: 121,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 3,
    gameTime: 10,
  });
  assert.deepEqual(manager.getState().stageRarities, {});
});

test('matcher rejects shop items, anvil cards, description snippets, and overlay rank rows; state protects completed stage colors', () => {
  const detail: HeroHexDetail = {
    championId: 111,
    patch: '16.23',
    heroWinRate: 0.5,
    augments: {
      prismatic: [],
      gold: [
        {
          id: '2101',
          name: '升级：无尽之刃',
          rarity: 'gold',
          winRate: 0.51,
          delta: 0.01,
          games: 2000,
          lowSample: false,
          tier: 'A',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '2102',
          name: '升级：死亡之舞',
          rarity: 'gold',
          winRate: 0.53,
          delta: 0.03,
          games: 2000,
          lowSample: false,
          tier: 'S',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '2103',
          name: '属性！',
          rarity: 'gold',
          winRate: 0.49,
          delta: -0.01,
          games: 1500,
          lowSample: false,
          tier: 'B',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '2104',
          name: '命运之武器',
          rarity: 'gold',
          winRate: 0.52,
          delta: 0.02,
          games: 2500,
          lowSample: false,
          tier: 'S',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '2105',
          name: '弹球',
          rarity: 'gold',
          winRate: 0.48,
          delta: -0.02,
          games: 1800,
          lowSample: false,
          tier: 'B',
          isMustPick: false,
          isTrap: false,
        },
      ],
      silver: [],
    },
    coreBuilds: [],
    spells: [],
    topItems: [],
  };

  const globalPool = [
    { id: '2101', name: '升级：无尽之刃', rarity: 'gold' as const },
    { id: '2102', name: '升级：死亡之舞', rarity: 'gold' as const },
    { id: '2103', name: '属性！', rarity: 'gold' as const },
    { id: '2104', name: '命运之武器', rarity: 'gold' as const },
    { id: '2105', name: '弹球', rarity: 'gold' as const },
    { id: '2106', name: '亮出你的剑', rarity: 'gold' as const },
  ];

  // Shop / Stat Anvil / HUD overlay / description lines should all yield 0 matches.
  const falseRes = matchAugmentChoices(
    [
      { text: '#18 命运之武器', cx: 0.25 },
      { text: '54.6%', cx: 0.28 },
      { text: '无尽之刃', cx: 0.5 },
      { text: '属性锻造器', cx: 0.5 },
      { text: '护甲碎片', cx: 0.5 },
      { text: '死亡之舞', cx: 0.72 },
      { text: '你的', cx: 0.72 },
    ],
    detail,
    null,
    { minConfidence: 0.58, allAugments: globalPool },
  );
  assert.equal(falseRes.choices.length, 0);

  // Legitimate prefixed augment still matches cleanly when prefix is present.
  const realRes = matchAugmentChoices(
    [
      { text: '升级：无尽之刃', cx: 0.25 },
      { text: '弹球', cx: 0.5 },
      { text: '命运之武器', cx: 0.75 },
    ],
    detail,
    null,
    { minConfidence: 0.58, allAugments: globalPool },
  );
  assert.equal(realRes.choices.length, 3);
  assert.equal(realRes.choices[0].name, '升级：无尽之刃');

  // Stage 1 closed, then Stage 2 appears while LiveClient temporarily still reports playerLevel=6.
  const manager = new LiveStateManager();
  manager.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 3,
    gameTime: 40,
  });
  manager.setDetectedChoices(realRes.choices, 'prismatic', 'screen');
  assert.equal(manager.getState().stageRarities[1], 'prismatic');
  manager.clearAutoDetectedChoices();

  manager.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 6,
    gameTime: 355,
  });
  manager.setDetectedChoices(realRes.choices, 'gold', 'screen');
  assert.equal(manager.getState().stageRarities[1], 'prismatic');
  assert.equal(manager.getState().stageRarities[2], 'gold');
});

test('bonus augment rounds (Lv 21 fans & KDA extra round) allocate stages 5/6 dynamically without overwriting stages 1-4', () => {
  assert.equal(resolveCurrentAugmentStage(21, 4), 5);
  assert.equal(getVisibleAugmentStages(1, {}).length, 4);
  assert.equal(getVisibleAugmentStages(5, { 1: 'gold', 5: 'gold' }).length, 5);
  assert.equal(getVisibleAugmentStages(4, { 1: 'gold', 5: 'prismatic', 6: 'gold' }).length, 6);

  const sampleChoices = [
    {
      slot: 0 as const,
      augmentId: '2104',
      name: '命运之武器',
      rarity: 'gold' as const,
      rawText: '命运之武器',
      confidence: 1,
      winRate: 0.52,
      recommended: true,
      reason: '推荐首选',
    },
  ];

  // Scenario A: Mid-game KDA extra round at Lv 9 after Stage 2 already completed -> Stage 5, preserves Stage 2; Stage 3 still writes to 3.
  const kdaMgr = new LiveStateManager();
  kdaMgr.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 7,
    playerTakedowns: 5,
    gameTime: 360,
  });
  kdaMgr.setDetectedChoices(sampleChoices, 'gold', 'screen');
  assert.equal(kdaMgr.getState().stageRarities[2], 'gold');
  kdaMgr.clearAutoDetectedChoices();

  kdaMgr.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 9,
    playerTakedowns: 12,
    gameTime: 480,
  });
  assert.equal(kdaMgr.getState().playerTakedowns, 12);
  kdaMgr.setDetectedChoices(sampleChoices, 'prismatic', 'screen');
  assert.equal(kdaMgr.getState().currentStage, 5);
  assert.equal(kdaMgr.getState().stageRarities[2], 'gold');
  assert.equal(kdaMgr.getState().stageRarities[5], 'prismatic');
  kdaMgr.clearAutoDetectedChoices();

  kdaMgr.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 11,
    playerTakedowns: 14,
    gameTime: 600,
  });
  kdaMgr.setDetectedChoices(sampleChoices, 'silver', 'screen');
  assert.equal(kdaMgr.getState().stageRarities[3], 'silver');
  kdaMgr.clearAutoDetectedChoices();

  kdaMgr.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 15,
    playerTakedowns: 18,
    gameTime: 800,
  });
  kdaMgr.setDetectedChoices(sampleChoices, 'silver', 'screen');
  assert.equal(kdaMgr.getState().stageRarities[4], 'silver');
  kdaMgr.clearAutoDetectedChoices();

  // Then Lv 21 Fans arrives after Stage 5 was already used by KDA -> allocates Stage 6!
  kdaMgr.updateLiveClient({
    connected: true,
    currentChampionId: 111,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 21,
    playerTakedowns: 24,
    gameTime: 1100,
  });
  kdaMgr.setDetectedChoices(sampleChoices, 'gold', 'screen');
  assert.equal(kdaMgr.getState().currentStage, 6);
  assert.equal(kdaMgr.getState().stageRarities[4], 'silver');
  assert.equal(kdaMgr.getState().stageRarities[5], 'prismatic');
  assert.equal(kdaMgr.getState().stageRarities[6], 'gold');
});

test('LiveStateManager initializes overlayPosition right by default and persists left/custom updates across Idle', () => {
  const mgr = new LiveStateManager();
  assert.deepEqual(mgr.getState().overlayPosition, { mode: 'right' });

  mgr.setOverlayPosition({ mode: 'left' });
  assert.deepEqual(mgr.getState().overlayPosition, { mode: 'left' });

  mgr.setOverlayPosition({ mode: 'custom', x: 1180, y: 92 });
  assert.deepEqual(mgr.getState().overlayPosition, { mode: 'custom', x: 1180, y: 92 });

  // Match reset should never wipe user's overlay dock/drag preference.
  mgr.updateLiveClient({
    connected: true,
    currentChampionId: 38,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: 7,
    gameTime: 300,
  });
  mgr.updateLiveClient({
    connected: false,
    currentChampionId: null,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: null,
    gameTime: null,
  });
  assert.deepEqual(mgr.getState().overlayPosition, { mode: 'custom', x: 1180, y: 92 });
});

test('computeCardBadgeStripLayout aligns Top20 and three card badges strictly above cards without overlapping card top or right HUD', () => {
  // 2560x1600 @ 1.5x Windows DPI -> 1707x1067 DIP
  const layout1610 = computeCardBadgeStripLayout({ x: 0, y: 0, width: 1707, height: 1067 });
  assert.ok(layout1610.y >= 6);
  assert.ok(layout1610.height >= 190);
  assert.ok(layout1610.y + layout1610.height <= Math.round(1067 * 0.21));
  assert.ok(layout1610.x + layout1610.width <= 1707 - 324 - 12);

  const slotW1610 = (layout1610.width * layout1610.slotWidthPct) / 100;
  const center1610 = 1707 / 2;
  const spacing1610 = 1067 * 0.342;
  assert.ok(Math.abs(layout1610.x + slotW1610 / 2 - (center1610 - spacing1610)) <= 2);
  assert.ok(Math.abs(layout1610.x + layout1610.width / 2 - center1610) <= 2);
  assert.ok(Math.abs(layout1610.x + layout1610.width - slotW1610 / 2 - (center1610 + spacing1610)) <= 2);

  // 1920x1080 @ 1.0x DIP
  const layout169 = computeCardBadgeStripLayout({ x: 0, y: 0, width: 1920, height: 1080 });
  assert.ok(layout169.y >= 6);
  assert.ok(layout169.height >= 190);
  assert.ok(layout169.y + layout169.height <= Math.round(1080 * 0.21));
  assert.ok(layout169.x + layout169.width <= 1920 - 324 - 12);

  // Compact 1280x720 display
  const layout720 = computeCardBadgeStripLayout({ x: 0, y: 0, width: 1280, height: 720 });
  assert.ok(layout720.y >= 6);
  assert.ok(layout720.height >= 135);
  assert.ok(layout720.y + layout720.height <= Math.round(720 * 0.21));
});

test('buildPlaystyleOptions expands CCHappy itemGroups with skill overrides and completes AramHex 3-core builds up to 6 items', () => {
  const sylasCC: CCHappyHeroData = {
    championId: 'Sylas',
    slug: 'sylas',
    guides: [
      {
        id: 'guide-0',
        name: '常规出装',
        primarySkill: 'Q',
        secondarySkill: 'E',
        pentakillFirstSkill: 'Q',
        pentakillSecondSkill: 'E',
        startingItems: [
          { id: 3112, name: '守护者法球', iconUrl: 'i3112' },
          { id: 1052, name: '增幅典籍', iconUrl: 'i1052' },
        ],
        summonerSpells: [
          { id: 32, key: 'SummonerSnowball', name: '雪球', iconUrl: 'sp32' },
          { id: 4, key: 'SummonerFlash', name: '闪现', iconUrl: 'sp4' },
        ],
        coreItems: [{ id: 3100, name: '巫妖之祸', iconUrl: 'i3100' }],
        optionalItems: [{ id: 3146, name: '海克斯科技枪刃', iconUrl: 'i3146' }],
        itemGroups: [
          {
            id: 'grp-ap',
            title: 'AP出装',
            items: [
              { id: 3100, name: '巫妖之祸', iconUrl: 'i3100' },
              { id: 4645, name: '影焰', iconUrl: 'i4645' },
              { id: 3089, name: '灭世者的死亡之帽', iconUrl: 'i3089' },
            ],
            optionalItems: [{ id: 3146, name: '海克斯科技枪刃', iconUrl: 'i3146' }],
          },
          {
            id: 'grp-crit',
            title: '暴击出装 （主W副E）',
            items: [
              { id: 3177, name: '守护者之刃', iconUrl: 'i3177', tip: '出门装守护者+长剑' },
              { id: 3508, name: '夺萃之镰', iconUrl: 'i3508' },
              { id: 3031, name: '无尽之刃', iconUrl: 'i3031' },
            ],
            optionalItems: [
              { id: 2517, name: '无穷饥渴', iconUrl: 'i2517' },
              { id: 6675, name: '纳沃利烁刃', iconUrl: 'i6675' },
            ],
          },
        ],
        prismaticAugments: [],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
    ],
  };

  const mockAram: HeroHexDetail = {
    championId: 517,
    patch: '16.23',
    augments: { prismatic: [], gold: [], silver: [] },
    coreBuilds: [
      {
        items: [
          { id: '3100', name: '巫妖之祸', iconUrl: 'i3100' },
          { id: '4645', name: '影焰', iconUrl: 'i4645' },
          { id: '3157', name: '中娅沙漏', iconUrl: 'i3157' },
        ],
        winRate: 0.562,
        pickRate: 0.18,
        games: 1200,
      },
    ],
    spells: [],
    topItems: [
      { id: '4645', name: '影焰', iconUrl: 'i4645', winRate: 0.58, delta: 0.04, games: 900, lowSample: false },
      { id: '3089', name: '灭世者的死亡之帽', iconUrl: 'i3089', winRate: 0.59, delta: 0.05, games: 800, lowSample: false },
      { id: '3135', name: '虚空之杖', iconUrl: 'i3135', winRate: 0.55, delta: 0.02, games: 700, lowSample: false },
      { id: '4646', name: '风暴狂涌', iconUrl: 'i4646', winRate: 0.54, delta: 0.01, games: 600, lowSample: false },
      { id: '3152', name: '海克斯科技火箭腰带', iconUrl: 'i3152', winRate: 0.53, delta: 0.01, games: 500, lowSample: false },
    ],
  };

  const opts = buildPlaystyleOptions(mockAram, sylasCC);
  assert.equal(opts.length, 3);
  assert.equal(opts[0]?.name, 'AP出装');
  assert.equal(opts[0]?.skillText, '主Q副E');
  assert.equal(opts[0]?.pentakillText, '五杀 1级Q/18级E');
  assert.equal(opts[0]?.enhanceFirstSkill, 'Q');
  assert.equal(opts[0]?.enhanceSecondSkill, 'E');
  assert.equal(opts[0]?.enhanceFromFallback, false);
  assert.equal(opts[0]?.startingItems?.length, 2);
  assert.equal(opts[1]?.name, '暴击出装');
  assert.equal(opts[1]?.skillText, '主W副E');
  assert.equal(opts[1]?.enhanceFirstSkill, 'Q');
  assert.equal(opts[1]?.enhanceSecondSkill, 'E');
  assert.equal(opts[1]?.startingTip, '出门装守护者+长剑');
  assert.equal(opts[1]?.optionalItems?.length, 2);
  assert.equal(opts[2]?.coreCount, 3);
  assert.equal(opts[2]?.items.length, 6);
  assert.equal(opts[2]?.startingItems?.length, 2);
  assert.equal(opts[2]?.optionalItems?.length, 1);
  assert.equal(opts[2]?.pentakillText, '五杀 1级Q/18级E');
  assert.equal(opts[2]?.enhanceFirstSkill, 'Q');
  assert.equal(opts[2]?.enhanceSecondSkill, 'E');
  const ids = opts[2]!.items.map((x) => String(x.id));
  assert.equal(new Set(ids).size, 6);

  // When a guide omits pentakillFirstSkill/pentakillSecondSkill, do NOT fabricate fake skill enhancements from primarySkill/secondarySkill
  const fallbackCC: CCHappyHeroData = {
    championId: 'Viktor',
    slug: 'viktor',
    guides: [
      {
        id: 'g-fb',
        name: '常规出装',
        primarySkill: 'E',
        secondarySkill: 'Q',
        startingItems: [],
        summonerSpells: [],
        coreItems: [{ id: 3118, name: '残疫', iconUrl: 'i3118' }],
        optionalItems: [],
        prismaticAugments: [],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
    ],
  };
  const fbOpts = buildPlaystyleOptions(null, fallbackCC);
  assert.equal(fbOpts[0]?.enhanceFirstSkill, undefined);
  assert.equal(fbOpts[0]?.enhanceSecondSkill, undefined);
  assert.equal(fbOpts[0]?.pentakillText, undefined);
});

test('evaluateSummonerSpellReminder alerts when Snowball or recommended spells are missing in ChampSelect', () => {
  const cchappy: CCHappyHeroData = {
    championId: 'Sylas',
    slug: 'sylas',
    guides: [
      {
        id: 'g0',
        name: '常规出装',
        startingItems: [],
        summonerSpells: [
          { id: 32, key: 'SummonerSnowball', name: '标记', iconUrl: '' },
          { id: 4, key: 'SummonerFlash', name: '闪现', iconUrl: '' },
        ],
        coreItems: [],
        optionalItems: [],
        prismaticAugments: [],
        goldAugments: [],
        silverAugments: [],
        trapAugments: [],
      },
    ],
  };

  const aram: HeroHexDetail = {
    championId: 517,
    patch: '16.23',
    augments: { prismatic: [], gold: [], silver: [] },
    coreBuilds: [],
    spells: [
      {
        spells: [
          { id: '32', name: '雪球', iconUrl: 'sp32' },
          { id: '4', name: '闪现', iconUrl: 'sp4' },
        ],
        winRate: 0.542,
        games: 5000,
      },
    ],
    topItems: [],
  };

  const miss = evaluateSummonerSpellReminder({
    phase: 'ChampSelect',
    equippedSpellIds: [4, 7],
    cchappy,
    aramhex: aram,
  });
  assert.ok(miss);
  assert.equal(miss.status, 'mismatch');
  assert.equal(miss.missingSnowball, true);
  assert.equal(miss.missingFlash, false);
  assert.match(miss.headline, /忘记带雪球/);

  const ok = evaluateSummonerSpellReminder({
    phase: 'ChampSelect',
    equippedSpellIds: [4, 32],
    cchappy,
    aramhex: aram,
  });
  assert.ok(ok);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.winRate, 0.542);

  const aramFallback = evaluateSummonerSpellReminder({
    phase: 'ChampSelect',
    equippedSpellIds: [14, 7],
    cchappy: null,
    aramhex: aram,
  });
  assert.ok(aramFallback);
  assert.equal(aramFallback.status, 'mismatch');
  assert.equal(aramFallback.missingSnowball, true);
  assert.equal(aramFallback.missingFlash, true);

  assert.equal(
    evaluateSummonerSpellReminder({
      phase: 'InGame',
      equippedSpellIds: [4, 7],
      cchappy,
      aramhex: aram,
    }),
    null,
  );
});

test('matchAugmentChoices detects 4-card augment rounds across 16:10, ultrawide, partial matches, and mixed layoutHint', () => {
  const detail: HeroHexDetail = {
    championId: 799,
    patch: '16.23',
    heroWinRate: 0.5,
    augments: {
      prismatic: [],
      gold: [
        {
          id: '3101',
          name: '面包和果酱',
          rarity: 'gold',
          winRate: 0.515,
          delta: 0.015,
          games: 2200,
          lowSample: false,
          tier: 'A',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '3102',
          name: '星界躯体',
          rarity: 'gold',
          winRate: 0.48,
          delta: -0.02,
          games: 2800,
          lowSample: false,
          tier: 'B',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '3103',
          name: '吸元秘术',
          rarity: 'gold',
          winRate: 0.545,
          delta: 0.045,
          games: 3400,
          lowSample: false,
          tier: 'S+',
          isMustPick: true,
          isTrap: false,
        },
        {
          id: '3104',
          name: '面包和黄油',
          rarity: 'gold',
          winRate: 0.495,
          delta: -0.005,
          games: 1900,
          lowSample: false,
          tier: 'A',
          isMustPick: false,
          isTrap: false,
        },
        {
          id: '3105',
          name: '鼓声暴起 低音轰鸣',
          rarity: 'gold',
          winRate: 0.573,
          delta: 0.073,
          games: 4100,
          lowSample: false,
          tier: 'S+',
          isMustPick: true,
          isTrap: false,
        },
        {
          id: '3106',
          name: '升级：耀光',
          rarity: 'gold',
          winRate: 0.458,
          delta: -0.042,
          games: 3000,
          lowSample: false,
          tier: 'C',
          isMustPick: false,
          isTrap: true,
        },
      ],
      silver: [],
    },
    coreBuilds: [],
    spells: [],
    topItems: [],
  };

  // 16:10 (2560x1600): 4 cards at dxH = -0.513, -0.171, +0.171, +0.513 -> cx = 0.1794, 0.3931, 0.6069, 0.8206
  const rect1610 = { x: 0, y: 0, w: 2560, h: 1600 };
  const full4 = matchAugmentChoices(
    [
      { text: '面包和果酱', cx: 0.1794, cy: 0.42, dxH: -0.513, slotHint: 0, layoutHint: 4 },
      { text: '星界躯体', cx: 0.3931, cy: 0.42, dxH: -0.171, slotHint: 1, layoutHint: 4 },
      { text: '吸元秘术', cx: 0.6069, cy: 0.42, dxH: 0.171, slotHint: 2, layoutHint: 4 },
      { text: '面包和黄油', cx: 0.8206, cy: 0.42, dxH: 0.513, slotHint: 3, layoutHint: 4 },
    ],
    detail,
    null,
    { windowRect: rect1610 },
  );
  assert.equal(full4.cardCount, 4);
  assert.equal(full4.inferredRarity, 'gold');
  assert.deepEqual(
    full4.choices.map((c) => ({ slot: c.slot, name: c.name, rec: c.recommended })),
    [
      { slot: 0, name: '面包和果酱', rec: false },
      { slot: 1, name: '星界躯体', rec: false },
      { slot: 2, name: '吸元秘术', rec: true },
      { slot: 3, name: '面包和黄油', rec: false },
    ],
  );

  // Same 4 cards using cx + windowRect only (Pass 1 lines without dxH or layoutHint)
  const full4FromCx = matchAugmentChoices(
    [
      { text: '面包和果酱', cx: 0.1794, cy: 0.42 },
      { text: '星界躯体', cx: 0.3931, cy: 0.42 },
      { text: '吸元秘术', cx: 0.6069, cy: 0.42 },
      { text: '面包和黄油', cx: 0.8206, cy: 0.42 },
    ],
    detail,
    null,
    { windowRect: rect1610 },
  );
  assert.equal(full4FromCx.cardCount, 4);
  assert.deepEqual(
    full4FromCx.choices.map((c) => c.slot),
    [0, 1, 2, 3],
  );

  // Partial 4-card recognition: only middle 2 cards (must map to slots 1 & 2, not 3-card 0 & 2)
  const partialMid2 = matchAugmentChoices(
    [
      { text: '星界躯体', cx: 0.3931, cy: 0.42, dxH: -0.171 },
      { text: '吸元秘术', cx: 0.6069, cy: 0.42, dxH: 0.171 },
    ],
    detail,
    null,
    { windowRect: rect1610 },
  );
  assert.equal(partialMid2.cardCount, 4);
  assert.deepEqual(
    partialMid2.choices.map((c) => ({ slot: c.slot, name: c.name })),
    [
      { slot: 1, name: '星界躯体' },
      { slot: 2, name: '吸元秘术' },
    ],
  );

  // Partial 4-card recognition: 3 of 4 cards (slots 0, 1, 2)
  const partial3of4 = matchAugmentChoices(
    [
      { text: '面包和果酱', cx: 0.1794, cy: 0.42, dxH: -0.513 },
      { text: '星界躯体', cx: 0.3931, cy: 0.42, dxH: -0.171 },
      { text: '吸元秘术', cx: 0.6069, cy: 0.42, dxH: 0.171 },
    ],
    detail,
    null,
    { windowRect: rect1610 },
  );
  assert.equal(partial3of4.cardCount, 4);
  assert.deepEqual(
    partial3of4.choices.map((c) => c.slot),
    [0, 1, 2],
  );

  // Dual-hypothesis isolation with mixed layoutHint=3 and layoutHint=4 lines
  const mixed3 = matchAugmentChoices(
    [
      { text: '星界躯体', cx: 0.286, dxH: -0.342 },
      { text: '鼓声暴起 低音轰鸣', cx: 0.5, dxH: 0 },
      { text: '升级：耀光', cx: 0.714, dxH: 0.342 },
      { text: '星界躯体', cx: 0.286, dxH: -0.342, slotHint: 0, layoutHint: 3 },
      { text: '鼓声暴起 低音轰鸣', cx: 0.5, dxH: 0, slotHint: 1, layoutHint: 3 },
      { text: '升级：耀光', cx: 0.714, dxH: 0.342, slotHint: 2, layoutHint: 3 },
      { text: '星界躯体', cx: 0.393, dxH: -0.171, slotHint: 1, layoutHint: 4 },
      { text: '升级：耀光', cx: 0.607, dxH: 0.171, slotHint: 2, layoutHint: 4 },
    ],
    detail,
    null,
    { windowRect: rect1610 },
  );
  assert.equal(mixed3.cardCount, 3);
  assert.deepEqual(
    mixed3.choices.map((c) => c.slot),
    [0, 1, 2],
  );

  // Ultrawide 21:9 (2560x1080) 3-card and 4-card matching via windowRect
  const rect219 = { x: 0, y: 0, w: 2560, h: 1080 };
  const aspect219 = 2560 / 1080;
  const uw3 = matchAugmentChoices(
    [
      { text: '星界躯体', cx: 0.5 - 0.342 / aspect219 },
      { text: '鼓声暴起 低音轰鸣', cx: 0.5 },
      { text: '升级：耀光', cx: 0.5 + 0.342 / aspect219 },
    ],
    detail,
    null,
    { windowRect: rect219 },
  );
  assert.equal(uw3.cardCount, 3);
  assert.equal(uw3.choices.length, 3);

  const uw4 = matchAugmentChoices(
    [
      { text: '面包和果酱', cx: 0.5 - 0.513 / aspect219 },
      { text: '星界躯体', cx: 0.5 - 0.171 / aspect219 },
      { text: '吸元秘术', cx: 0.5 + 0.171 / aspect219 },
      { text: '面包和黄油', cx: 0.5 + 0.513 / aspect219 },
    ],
    detail,
    null,
    { windowRect: rect219 },
  );
  assert.equal(uw4.cardCount, 4);
  assert.deepEqual(
    uw4.choices.map((c) => c.slot),
    [0, 1, 2, 3],
  );
});

test('computeCardBadgeStripLayout aligns 4 card badges cleanly and LiveStateManager tracks detectedCardCount', () => {
  for (const rect of [
    { x: 0, y: 0, width: 1707, height: 1067 },
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: 0, y: 0, width: 1280, height: 720 },
  ]) {
    const layout4 = computeCardBadgeStripLayout(rect, 4);
    assert.ok(layout4.y >= 6);
    assert.ok(layout4.y + layout4.height <= Math.round(rect.height * 0.21));
    assert.ok(layout4.slotWidthPct >= 19.5 && layout4.slotWidthPct <= 21.0);
    const slotW = (layout4.width * layout4.slotWidthPct) / 100;
    const center = rect.width / 2;
    const spacing = rect.height * 0.342;
    const expectedCenters = [-1.5, -0.5, 0.5, 1.5].map((k) => center + k * spacing);
    const actualCenters = [0, 1, 2, 3].map(
      (i) => layout4.x + slotW / 2 + (i * (layout4.width - slotW)) / 3,
    );
    for (let i = 0; i < 4; i++) {
      assert.ok(Math.abs(actualCenters[i] - expectedCenters[i]) <= 2);
    }
  }

  const mgr = new LiveStateManager();
  mgr.updateLiveClient({
    connected: true,
    currentChampionId: 799,
    allyChampionIds: [],
    enemyChampionIds: [],
  });
  assert.equal(mgr.getState().detectedCardCount, 3);

  const fourChoices = [0, 1, 2, 3].map((slot) => ({
    slot: slot as 0 | 1 | 2 | 3,
    augmentId: String(3101 + slot),
    name: `海克斯${slot}`,
    rarity: 'gold' as const,
    rawText: `海克斯${slot}`,
    confidence: 1,
    winRate: 0.5 + slot * 0.01,
    recommended: slot === 3,
    reason: '已识别',
  }));
  mgr.setDetectedChoices(fourChoices, 'gold', 'screen', 4);
  assert.equal(mgr.getState().detectedCardCount, 4);

  mgr.clearAutoDetectedChoices();
  assert.equal(mgr.getState().detectedCardCount, 3);

  mgr.setDetectedChoices(fourChoices, 'gold', 'manual', 4);
  assert.equal(mgr.getState().detectedCardCount, 4);
  mgr.addPickedAugment('3104');
  assert.equal(mgr.getState().detectedCardCount, 3);

  mgr.setDetectedChoices(fourChoices, 'gold', 'manual', 4);
  mgr.clearDetectedChoices();
  assert.equal(mgr.getState().detectedCardCount, 3);
});

test('matchAugmentChoices recovers dense 2-char augment 豪猪 via description snippet fallback without false-triggering standalone descriptions', () => {
  const globalMeta = [
    { id: '2139', name: '豪猪', rarity: 'gold' as const },
    { id: '2137', name: '命运之武器', rarity: 'gold' as const },
    { id: '3099', name: '升级：无尽之刃', rarity: 'gold' as const },
  ];

  // Exact OCR line pattern captured in diagnostic log (19:36:55): Slot 0 lost "豪猪" title, kept tag + description
  const recovered = matchAugmentChoices(
    [
      { text: '复 原 力 伤 害', cx: 0.28, cy: 0.25, dxH: -0.342, slotHint: 0, layoutHint: 3 },
      { text: '承 受 来 自 英 雄 的 伤 害 会 积 攒 一 次 尖 针 迸 发 ，', cx: 0.28, cy: 0.65, dxH: -0.342, slotHint: 0, layoutHint: 3 },
      { text: '命 运 之 武 器', cx: 0.5, cy: 0.35, dxH: 0, slotHint: 1, layoutHint: 3 },
      { text: '升 级 ： 无 尽 之 刃', cx: 0.72, cy: 0.35, dxH: 0.342, slotHint: 2, layoutHint: 3 },
    ],
    null,
    null,
    { allAugments: globalMeta, windowRect: { x: 0, y: 0, w: 2560, h: 1600 } },
  );

  assert.equal(recovered.cardCount, 3);
  assert.equal(recovered.choices.length, 3);
  assert.equal(recovered.choices[0]?.slot, 0);
  assert.equal(recovered.choices[0]?.name, '豪猪');
  assert.equal(recovered.choices[0]?.augmentId, '2139');
  assert.equal(recovered.choices[1]?.name, '命运之武器');
  assert.equal(recovered.choices[2]?.name, '升级：无尽之刃');

  // Guard: standalone description snippet with zero confirmed card titles must NOT trigger
  const standalone = matchAugmentChoices(
    [{ text: '承 受 来 自 英 雄 的 伤 害 会 积 攒 一 次 尖 针 迸 发 ，', cx: 0.28, dxH: -0.342 }],
    null,
    null,
    { allAugments: globalMeta, windowRect: { x: 0, y: 0, w: 2560, h: 1600 } },
  );
  assert.equal(standalone.choices.length, 0);
});

test('fated weapon detection and style-aware optimal item selection', () => {
  assert.deepEqual(isFatedWeaponActive([], []), { active: false, source: 'none' });
  assert.deepEqual(
    isFatedWeaponActive([{ augmentId: '3081', name: '命运之武器' }], []),
    { active: true, source: 'offered' },
  );
  assert.deepEqual(
    isFatedWeaponActive([{ augmentId: '9999', name: '命定武器' }], []),
    { active: true, source: 'offered' },
  );
  assert.deepEqual(isFatedWeaponActive([], ['3081']), { active: true, source: 'picked' });

  const splitRecs = selectFatedWeaponRecommendations(
    [
      { id: '3302', name: '界弓', iconUrl: '', style: 'AP', winRate: 0.606, controlWinRate: 0.54, delta: 0.066, games: 2605, lowSample: false },
      { id: '3115', name: '纳什之牙', iconUrl: '', style: 'AP', winRate: 0.59, controlWinRate: 0.54, delta: 0.05, games: 5000, lowSample: false },
      { id: '6672', name: '海妖杀手', iconUrl: '', style: 'AD', winRate: 0.585, controlWinRate: 0.52, delta: 0.065, games: 1900, lowSample: false },
      { id: '3074', name: '贪欲九头蛇', iconUrl: '', style: '坦克', winRate: 0.55, controlWinRate: 0.51, delta: 0.04, games: 900, lowSample: false },
    ],
    3,
  );
  assert.equal(splitRecs.length, 3);
  assert.deepEqual(
    splitRecs.map((x) => x.style),
    ['AP', 'AD', '坦克'],
  );
});

test('computeChampSelectOverlayLayout aligns up to 5 team slots and 10 left-aligned bench slots across resolutions', () => {
  const layout = computeChampSelectOverlayLayout(5, 6);
  assert.equal(layout.teamSlots.length, 5);
  assert.equal(layout.benchSlots.length, 6);
  assert.ok(layout.teamSlots[0].topPct < layout.teamSlots[4].topPct);
  assert.ok(Math.abs(layout.teamSlots[0].leftPct - 6.85) < 0.05);
  assert.ok(Math.abs(layout.benchSlots[0].leftPct - 30.9) < 0.05);
  assert.ok(Math.abs(layout.benchSlots[1].leftPct - layout.benchSlots[0].leftPct - 4.79) < 0.05);
  assert.ok(layout.benchSlots[5].leftPct < 60);

  const clamped = computeChampSelectOverlayLayout(9, 15);
  assert.equal(clamped.teamSlots.length, 5);
  assert.equal(clamped.benchSlots.length, 10);

  // Verify electron/clientWindow.ts enables per-monitor DPI awareness so Windows 125%/150%/200% scaling aligns cleanly
  const clientWinSrc = readFileSync(
    path.join(process.cwd(), 'electron', 'clientWindow.ts'),
    'utf8',
  );
  assert.ok(clientWinSrc.includes('SetProcessDpiAwareness'));
  assert.ok(clientWinSrc.includes('EnableDpiAwareness'));
});

test('buildSummonerProfile summarizes overall, ARAM/Hextech ARAM win rate, streaks, and skips remakes', () => {
  const profile = buildSummonerProfile(
    {
      puuid: 'p-1',
      gameName: '海克斯选手',
      tagLine: '8888',
      summonerLevel: 320,
      profileIconId: 588,
    },
    [
      {
        gameId: 101,
        queueId: 2400,
        gameDuration: 920,
        gameCreation: 3000,
        participants: [{ championId: 517, stats: { win: true, kills: 12, deaths: 4, assists: 16, item0: 4645, item1: 4646 } }],
      },
      {
        gameId: 102,
        queueId: 2400,
        gameDuration: 840,
        gameCreation: 2000,
        participants: [{ championId: 517, stats: { win: true, kills: 8, deaths: 6, assists: 14, item0: 3146 } }],
      },
      {
        gameId: 103,
        queueId: 420,
        gameDuration: 1800,
        gameCreation: 1000,
        participants: [{ championId: 11, stats: { win: false, kills: 5, deaths: 5, assists: 3 } }],
      },
      {
        gameId: 104,
        queueId: 2400,
        gameDuration: 120,
        gameCreation: 4000,
        participants: [{ championId: 901, stats: { win: false, kills: 0, deaths: 0, assists: 0 } }],
      },
    ],
    '16.23.1',
  );

  assert.equal(profile.summoner?.displayName, '海克斯选手#8888');
  assert.equal(profile.overall.games, 3);
  assert.equal(profile.overall.wins, 2);
  assert.equal(profile.overall.losses, 1);
  assert.equal(profile.overall.streakType, 'win');
  assert.equal(profile.overall.streakCount, 2);
  assert.equal(profile.aram.games, 2);
  assert.equal(profile.aram.wins, 2);
  assert.equal(profile.aram.hextechGames, 2);
  assert.equal(profile.topChampions[0]?.championId, 517);
  assert.equal(profile.topChampions[0]?.games, 2);
});

test('LocalDataManager persists offlineMode and reports local cache status', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-localdata-'));
  try {
    const reg = new ChampionRegistry({ dataDir: tmpDir });
    const hex = new HexDataStore(tmpDir);
    const cc = new CCHappyStore(tmpDir);
    const mgr = new LocalDataManager(reg, hex, cc, tmpDir);
    await mgr.init();
    assert.equal(mgr.isOfflineMode(), false);

    const updated = await mgr.setOfflineMode(true);
    assert.equal(updated.offlineMode, true);

    const mgr2 = new LocalDataManager(reg, hex, cc, tmpDir);
    await mgr2.init();
    assert.equal(mgr2.isOfflineMode(), true);
    const status = await mgr2.getStatus();
    assert.equal(status.offlineMode, true);
    assert.ok(status.championsCount > 0);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveDesktopDataDir prefers install directory when packaged and migrates legacy files', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'hexwing-datadir-'));
  try {
    const installDir = path.join(root, 'install');
    const userDataDir = path.join(root, 'appdata');
    mkdirSync(installDir, { recursive: true });
    mkdirSync(path.join(userDataDir, 'data', 'cache'), { recursive: true });
    writeFileSync(path.join(userDataDir, 'data', 'sites.json'), '{"ok":true}', 'utf8');
    writeFileSync(
      path.join(userDataDir, 'data', 'cache', 'summoner-profile.json'),
      '{"summoner":{"displayName":"测试"}}',
      'utf8',
    );

    const res = resolveDesktopDataDir({
      isPackaged: true,
      execPath: path.join(installDir, 'HexWing.exe'),
      userDataDir,
    });
    assert.equal(res.usingInstallDir, true);
    assert.equal(res.dataDir, path.join(installDir, 'data'));
    assert.equal(res.migratedCount, 2);
    assert.equal(readFileSync(path.join(installDir, 'data', 'sites.json'), 'utf8'), '{"ok":true}');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildAramHexMirrorBases prioritizes CDN mirrors before raw.githubusercontent.com and honors env override', () => {
  const defaultBases = buildAramHexMirrorBases('');
  assert.ok(defaultBases[0].includes('cdn.jsdelivr.net'));
  assert.ok(defaultBases.some((b) => b.includes('fastly.jsdelivr.net')));
  assert.ok(defaultBases.some((b) => b.includes('raw.githubusercontent.com')));

  const customBases = buildAramHexMirrorBases('https://mirror.example.com/aramhex/');
  assert.equal(customBases[0], 'https://mirror.example.com/aramhex');
});

test('OCR worker script preserves 3-card middle-slot scanning and tight upper-title inverted fallback', () => {
  const script = buildAutoOcrWorkerScript();
  assert.ok(script.includes('$has3Evidence'));
  assert.ok(script.includes('$isCenterMissing'));
  assert.ok(script.includes('$upperInv'));
});

test('parseRankedStats and estimateHiddenMmr compute ranked badges, MMR breakdown, and 5-axis radar', () => {
  const ranked = parseRankedStats({
    queues: [
      { queueType: 'RANKED_SOLO_5x5', tier: 'EMERALD', division: 'II', leaguePoints: 45, wins: 32, losses: 24 },
      { queueType: 'RANKED_FLEX_SR', tier: 'GOLD', division: 'I', leaguePoints: 20, wins: 10, losses: 10 },
    ],
  });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].label, '单双排位');
  assert.equal(ranked[0].tierCn, '翡翠');
  assert.equal(ranked[0].division, 'II');

  const aramStats = {
    games: 15,
    wins: 10,
    losses: 5,
    winRate: 10 / 15,
    avgKills: 11.2,
    avgDeaths: 5.4,
    avgAssists: 16.5,
    kdaRatio: 5.13,
    avgDamage: 34000,
    streakType: 'win' as const,
    streakCount: 3,
    hextechGames: 12,
  };
  const mmr = estimateHiddenMmr(ranked, aramStats, aramStats);
  assert.ok(mmr);
  assert.ok(mmr.mmr > 2000);
  assert.equal(mmr.confidence, 'high');
  assert.ok(mmr.breakdown.winRateDelta > 0);
  assert.ok(mmr.breakdown.performanceDelta > 0);
  assert.ok(mmr.radar.winRate >= 65 && mmr.radar.kda >= 85);
});

test('buildMatchDetail computes 10-player scores, MVP/SVP, damage shares, badges, and orders local team first', () => {
  const mkPlayer = (
    pid: number,
    teamId: 100 | 200,
    win: boolean,
    k: number,
    d: number,
    a: number,
    dmg: number,
    taken: number,
    gold: number,
    extra: Record<string, unknown> = {},
  ) => ({
    participantId: pid,
    teamId,
    championId: 100 + pid,
    spell1Id: 4,
    spell2Id: 32,
    stats: {
      win,
      kills: k,
      deaths: d,
      assists: a,
      champLevel: 18,
      totalDamageDealtToChampions: dmg,
      totalDamageTaken: taken,
      goldEarned: gold,
      item0: 4645,
      item1: 4646,
      ...extra,
    },
  });

  const detail = buildMatchDetail(
    {
      gameId: 998877,
      queueId: 2400,
      gameDuration: 960,
      gameCreation: 1700000000000,
      participants: [
        mkPlayer(1, 100, false, 15, 5, 12, 42000, 18000, 15000),
        mkPlayer(2, 100, false, 4, 11, 8, 12000, 22000, 11000),
        mkPlayer(6, 200, true, 18, 3, 14, 52000, 21000, 17500, { pentaKills: 1, playerAugment1: 3081 }),
        mkPlayer(7, 200, true, 5, 8, 22, 18000, 48000, 13000),
      ],
      participantIdentities: [
        { participantId: 1, player: { gameName: '敌方大腿', tagLine: '1111', puuid: 'p-1' } },
        { participantId: 2, player: { gameName: '敌方二号', tagLine: '2222', puuid: 'p-2' } },
        { participantId: 6, player: { gameName: '我自己', tagLine: '8888', puuid: 'me-puuid' } },
        { participantId: 7, player: { gameName: '好队友', tagLine: '9999', puuid: 'p-7' } },
      ],
    },
    { puuid: 'me-puuid' },
    new Map([['3081', { name: '命运之武器', rarity: 'gold' }]]),
  );

  assert.ok(detail);
  assert.equal(detail.teams[0].teamId, 200);
  const me = detail.teams[0].participants.find((p) => p.isLocal);
  assert.ok(me);
  assert.equal(me.isMvp, true);
  assert.equal(me.rankInMatch, 1);
  assert.ok(me.badges.includes('五杀'));
  assert.ok(me.badges.includes('伤害最高'));
  assert.equal(me.augments[0]?.name, '命运之武器');

  const svp = detail.teams[1].participants.find((p) => p.isSvp);
  assert.equal(svp?.participantId, 1);

  const tank = detail.teams[0].participants.find((p) => p.participantId === 7);
  assert.ok(tank?.badges.includes('扛伤最多'));
});

test('enrichProfileWithMatchDetails computes 8-metric performance averages, blue/red side split, lobby MMR rug stats, and histogram', () => {
  const baseProfile = buildSummonerProfile(
    {
      puuid: 'me-puuid',
      gameName: '召唤师示例',
      tagLine: '12345',
      summonerLevel: 410,
      profileIconId: 588,
    },
    [
      {
        gameId: 5001,
        queueId: 2400,
        gameDuration: 1000,
        gameCreation: 2000000,
        participants: [{ championId: 517, teamId: 100, stats: { win: true, kills: 12, deaths: 5, assists: 18, item0: 4645 } }],
      },
      {
        gameId: 5002,
        queueId: 2400,
        gameDuration: 900,
        gameCreation: 1000000,
        participants: [{ championId: 901, teamId: 200, stats: { win: false, kills: 8, deaths: 7, assists: 10, item0: 3031 } }],
      },
    ],
    '16.23.1',
  );

  const mkDetail = (gameId: number, myTeam: 100 | 200, win: boolean) =>
    buildMatchDetail(
      {
        gameId,
        queueId: 2400,
        gameDuration: gameId === 5001 ? 1000 : 900,
        gameCreation: gameId === 5001 ? 2000000 : 1000000,
        participants: [
          {
            participantId: 1,
            teamId: myTeam,
            championId: 517,
            stats: {
              win,
              kills: win ? 12 : 8,
              deaths: win ? 5 : 7,
              assists: win ? 18 : 10,
              champLevel: 18,
              totalDamageDealtToChampions: 36000,
              totalDamageTaken: 24000,
              goldEarned: 16000,
              totalMinionsKilled: 60,
              playerAugment1: 3081,
            },
          },
          {
            participantId: 2,
            teamId: myTeam,
            championId: 62,
            stats: {
              win,
              kills: 10,
              deaths: 8,
              assists: 14,
              champLevel: 18,
              totalDamageDealtToChampions: 24000,
              totalDamageTaken: 36000,
              goldEarned: 14000,
              totalMinionsKilled: 40,
            },
          },
          {
            participantId: 6,
            teamId: myTeam === 100 ? 200 : 100,
            championId: 11,
            stats: {
              win: !win,
              kills: 11,
              deaths: 10,
              assists: 9,
              champLevel: 18,
              totalDamageDealtToChampions: 29000,
              totalDamageTaken: 28000,
              goldEarned: 15000,
              totalMinionsKilled: 50,
            },
          },
          {
            participantId: 7,
            teamId: myTeam === 100 ? 200 : 100,
            championId: 89,
            stats: {
              win: !win,
              kills: 4,
              deaths: 12,
              assists: 18,
              champLevel: 18,
              totalDamageDealtToChampions: 14000,
              totalDamageTaken: 42000,
              goldEarned: 12000,
              totalMinionsKilled: 30,
            },
          },
        ],
        participantIdentities: [
          { participantId: 1, player: { gameName: '召唤师示例', tagLine: '12345', puuid: 'me-puuid' } },
          { participantId: 2, player: { gameName: '队友A', tagLine: '1001', puuid: 'ally-1' } },
          { participantId: 6, player: { gameName: '对手A', tagLine: '2001', puuid: 'enemy-1' } },
          { participantId: 7, player: { gameName: '对手B', tagLine: '2002', puuid: 'enemy-2' } },
        ],
      },
      { puuid: 'me-puuid' },
      new Map([['3081', { name: '命运之武器', rarity: 'gold' }]]),
      new Map([
        ['me-puuid', { mmr: 1880, tierCn: '翡翠 II' }],
        ['ally-1', { mmr: 1920, tierCn: '翡翠 I' }],
        ['enemy-1', { mmr: 2040, tierCn: '钻石 IV' }],
        ['enemy-2', { mmr: 1760, tierCn: '铂金 II' }],
      ]),
    )!;

  const detailsMap = new Map([
    [5001, mkDetail(5001, 100, true)],
    [5002, mkDetail(5002, 200, false)],
  ]);

  const enriched = enrichProfileWithMatchDetails(baseProfile, detailsMap);
  assert.ok(enriched.performanceAverages);
  assert.equal(enriched.performanceAverages.sampleCount, 2);
  assert.ok(enriched.performanceAverages.avgDamageShare > 0.5);
  assert.ok(enriched.performanceAverages.avgDamageConversion > 2.0);
  assert.equal(enriched.performanceAverages.avgDurationSec, 950);

  assert.ok(enriched.sideSplit);
  assert.equal(enriched.sideSplit.blue.games, 1);
  assert.equal(enriched.sideSplit.blue.wins, 1);
  assert.equal(enriched.sideSplit.red.games, 1);
  assert.equal(enriched.sideSplit.red.losses, 1);

  assert.ok(enriched.mmrEstimate);
  assert.equal(enriched.mmrEstimate.histogramBins.length, 10);
  assert.ok(enriched.mmrEstimate.performanceScore100 >= 1 && enriched.mmrEstimate.performanceScore100 <= 100);
  assert.ok(enriched.mmrEstimate.lobby);
  assert.ok(enriched.mmrEstimate.lobby.totalSamples >= 4);
  assert.equal(enriched.recentMatches[0]?.augments?.[0]?.name, '命运之武器');
  assert.ok((enriched.recentMatches[0]?.myTeamAvgMmr ?? 0) > 1800);
});

test('computeOptimalWindowBounds and resolveStartupWindowState adapt to all monitor sizes and validate saved state', () => {
  // 2560x1600 @ 150% DPI -> 1707x1027 workArea: spacious ~1450x904 centered window
  const wq = computeOptimalWindowBounds({ x: 0, y: 0, width: 1707, height: 1027 });
  assert.ok(wq.width >= 1340 && wq.width <= 1460);
  assert.ok(wq.height >= 820 && wq.height <= 920);
  assert.equal(wq.shouldMaximize, false);
  assert.ok(Math.abs(wq.x * 2 + wq.width - 1707) <= 2);

  // 1920x1080 @ 125% DPI -> 1536x824 workArea: fills comfortably (~92% x 90%)
  const med = computeOptimalWindowBounds({ x: 0, y: 0, width: 1536, height: 824 });
  assert.ok(med.width >= 1380 && med.width <= 1440);
  assert.ok(med.height >= 720 && med.height <= 760);
  assert.equal(med.shouldMaximize, false);

  // Compact laptop 1080x660 -> auto maximize
  const compact = computeOptimalWindowBounds({ x: 0, y: 0, width: 1080, height: 660 });
  assert.equal(compact.shouldMaximize, true);

  // Off-screen saved bounds fallback to fresh optimal bounds
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const offscreen = resolveStartupWindowState(
    { x: 3000, y: 100, width: 1200, height: 800, userCustomized: true, displayWidth: 1920, displayHeight: 1040 },
    primary,
    [primary],
  );
  assert.equal(offscreen.usedSavedState, false);
  assert.ok(offscreen.x >= 0 && offscreen.x < primary.width);

  // Valid user-customized bounds on same display are preserved
  const custom = resolveStartupWindowState(
    { x: 120, y: 80, width: 1320, height: 860, userCustomized: true, displayWidth: 1920, displayHeight: 1040 },
    primary,
    [primary],
  );
  assert.equal(custom.usedSavedState, true);
  assert.equal(custom.width, 1320);
  assert.equal(custom.height, 860);

  // Legacy narrow mobile-sized saved windows (<900px) auto-upgrade on roomy desktop displays
  const legacyNarrow = resolveStartupWindowState(
    { x: 200, y: 120, width: 420, height: 760, userCustomized: true, displayWidth: 1920, displayHeight: 1040 },
    primary,
    [primary],
  );
  assert.equal(legacyNarrow.usedSavedState, false);
  assert.ok(legacyNarrow.width >= 1340);

  // Display resolution change resets to fresh optimal bounds automatically
  const monitorSwitched = resolveStartupWindowState(
    { x: 120, y: 80, width: 1320, height: 860, userCustomized: true, displayWidth: 1280, displayHeight: 720 },
    primary,
    [primary],
  );
  assert.equal(monitorSwitched.usedSavedState, false);
});

test('Commercial desktop chrome keeps GPU acceleration on, preserves drag region, and builds mirror download URLs', () => {
  const mainSrc = readFileSync(path.join(process.cwd(), 'electron', 'main.ts'), 'utf8');
  assert.ok(!mainSrc.includes('app.disableHardwareAcceleration()'));
  assert.ok(mainSrc.includes('backgroundThrottling: true'));

  const cssSrc = readFileSync(path.join(process.cwd(), 'web', 'src', 'styles.css'), 'utf8');
  assert.ok(cssSrc.includes('.app-shell.desktop-win .topbar'));
  assert.ok(cssSrc.includes('padding-right: 150px'));
  assert.ok(cssSrc.includes('.topbar-drag-spacer'));
  assert.ok(!cssSrc.includes('@keyframes hwStatusPulse'));

  const urls = buildInstallerDownloadUrls('v1.11.0');
  assert.equal(
    urls.directDownloadUrl,
    'https://github.com/WendelYu/HexWing/releases/download/v1.11.0/HexWing-Setup-1.11.0-win-x64.exe',
  );
  assert.equal(
    urls.mirrorDownloadUrl,
    'https://ghfast.top/https://github.com/WendelYu/HexWing/releases/download/v1.11.0/HexWing-Setup-1.11.0-win-x64.exe',
  );
});

test('Production server exposes clean commercial state, dual-core hero modules, and removes legacy mock endpoints', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-commercial-'));
  writeFileSync(
    path.join(tmpDir, 'local-data-config.json'),
    JSON.stringify({ offlineMode: true, lastFullSyncAt: null }),
  );

  const srv = await startHexWingServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: tmpDir,
    disableWatchers: true,
    printQr: false,
  });

  try {
    const stateRes = await fetch(`${srv.localUrl}/api/state`);
    assert.equal(stateRes.status, 200);
    const st = (await stateRes.json()) as Record<string, unknown>;
    assert.equal(st.phase, 'Idle');
    assert.equal('simulationActive' in st, false);

    // Legacy simulation endpoints must not exist as API handlers
    const simRes = await fetch(`${srv.localUrl}/api/simulate`, { method: 'POST' });
    assert.equal(simRes.status, 404);

    const sitesRes = await fetch(`${srv.localUrl}/api/sites`);
    const sitesData = (await sitesRes.json()) as { sites: SiteConfig[] };
    assert.equal(sitesData.sites[0]?.name, 'HexWing 双核攻略');

    const modRes = await fetch(`${srv.localUrl}/api/heroes/901/modules`);
    assert.equal(modRes.status, 200);
    const modData = (await modRes.json()) as { championId: number };
    assert.equal(modData.championId, 901);
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('NSIS installer script preserves install-dir data and prevents cross-drive update abort', () => {
  const nsh = readFileSync(path.join(process.cwd(), 'build', 'installer.nsh'), 'utf8');
  assert.ok(nsh.includes('!macro customRemoveFiles'));
  assert.ok(nsh.includes('!macro customUnInstallCheck'));
  assert.ok(nsh.includes('!macro customUnInstallCheckCurrentUser'));
  assert.ok(nsh.includes('${if} ${isUpdated}'));
  assert.ok(!nsh.includes('$installationDir'));
  const updaterSrc = readFileSync(path.join(process.cwd(), 'electron', 'updater.ts'), 'utf8');
  assert.ok(updaterSrc.includes('autoUpdater.quitAndInstall(true, true)'));
  assert.ok(updaterSrc.includes('autoUpdater.disableWebInstaller = true'));
});

test('buildMatchDetail backfills 5/5 Hextech MMR for unranked ARAM lobbies, computes normalized damageConversionRatio, and builds 10-player LiveBattlePayload', () => {
  const participants = Array.from({ length: 10 }, (_, idx) => {
    const pid = idx + 1;
    const isBlue = pid <= 5;
    return {
      participantId: pid,
      teamId: isBlue ? 100 : 200,
      championId: 45 + idx,
      spell1Id: 4,
      spell2Id: 32,
      stats: {
        win: isBlue,
        kills: isBlue ? 8 + idx : 5 + (idx % 4),
        deaths: isBlue ? 6 : 9,
        assists: isBlue ? 22 : 14,
        champLevel: 18,
        totalDamageDealtToChampions: isBlue ? 32000 + idx * 4500 : 26000 + (idx - 5) * 3200,
        totalDamageTaken: 24000 + idx * 1800,
        goldEarned: 14500 + idx * 500,
        playerAugment1: 3081,
      },
    };
  });

  const participantIdentities = Array.from({ length: 10 }, (_, idx) => ({
    participantId: idx + 1,
    player: {
      puuid: `player-puuid-${idx + 1}`,
      gameName: `召唤师${idx + 1}`,
      tagLine: `800${idx + 1}`,
    },
  }));

  // Only 1 player out of 10 has a known Ranked anchor; the remaining 9 are unranked ARAM players!
  const detail = buildMatchDetail(
    {
      gameId: 99001,
      queueId: 2400,
      gameMode: 'ARAM',
      gameDuration: 1080,
      gameCreation: 1765000000000,
      participants,
      participantIdentities,
    },
    { puuid: 'player-puuid-1' },
    new Map([['3081', { name: '牙仙子', rarity: 'gold' }]]),
    new Map([['player-puuid-1', { mmr: 1856, tierCn: '铂金 II' }]]),
  );

  assert.ok(detail);
  assert.equal(detail.teams.length, 2);
  for (const team of detail.teams) {
    assert.equal(team.participants.length, 5);
    assert.equal(team.rankedKnownCount, 5);
    assert.ok((team.avgMmr ?? 0) >= 1200 && (team.avgMmr ?? 0) <= 2600);
    for (const p of team.participants) {
      assert.equal(typeof p.estimatedMmr, 'number');
      assert.ok((p.estimatedMmr ?? 0) >= 900);
      assert.ok(Boolean(p.rankTierCn));
      assert.ok(typeof p.damageConversionRatio === 'number' && p.damageConversionRatio > 0.3 && p.damageConversionRatio < 2.5);
      assert.ok(typeof p.performanceScoreDecimal === 'number');
    }
  }
  assert.equal(detail.lobbyKnownExcludeSelf, 9);
  assert.equal(typeof detail.lobbyAvgExcludeSelf, 'number');

  const battle = buildRecentLiveBattleFromDetail(detail, 'player-puuid-1');
  assert.equal(battle.mode, 'recent');
  assert.ok(battle.allyTeam);
  assert.ok(battle.enemyTeam);
  assert.equal(battle.allyTeam.knownCount, 5);
  assert.equal(battle.enemyTeam.knownCount, 5);
  assert.equal(battle.allyTeam.winProbPct + battle.enemyTeam.winProbPct, 100);
  assert.ok(battle.allyTeam.players.some((p) => p.isSelf && p.tagTone === 'self'));
});

test('estimatePlayerMmrFromHistoryAndRank and computeHextechPersona produce accurate unranked ARAM priors and 16-type combat personas', () => {
  const strongUnrankedHistory = Array.from({ length: 12 }, (_, idx) => ({
    gameId: 7000 + idx,
    queueId: 2400,
    gameMode: 'ARAM',
    gameDuration: 960,
    participants: [
      {
        participantId: 1,
        championId: 11,
        stats: {
          win: idx < 9, // 75% win rate
          kills: 15,
          deaths: 5,
          assists: 22,
          totalDamageDealtToChampions: 46000,
          goldEarned: 16500,
        },
      },
    ],
  }));

  const est = estimatePlayerMmrFromHistoryAndRank([], strongUnrankedHistory, undefined, 1750);
  assert.ok(est.mmr > 1720);
  assert.equal(est.games, 12);
  assert.equal(est.winRate, 0.75);
  assert.ok((est.avgScoreDecimal ?? 0) > 68);

  const frontlinePersona = computeHextechPersona(
    {
      sampleCount: 15,
      avgPerformanceScore: 68,
      avgPerformanceScoreDecimal: 68.4,
      avgKdaRatio: 3.6,
      avgKills: 8,
      avgDeaths: 9.2,
      avgAssists: 25,
      avgDamageShare: 0.19,
      avgDamageTakenShare: 0.25,
      avgGoldShare: 0.205,
      avgDamageConversion: 2.1,
      avgDamageConversionRatio: 0.93,
      avgKillParticipation: 0.72,
      avgDurationSec: 980,
    },
    {
      games: 15,
      wins: 9,
      losses: 6,
      winRate: 0.6,
      avgKills: 8,
      avgDeaths: 9.2,
      avgAssists: 25,
      kdaRatio: 3.6,
      streakCount: 2,
      streakType: 'win',
    },
  );
  assert.equal(frontlinePersona.code, 'FUGN');
  assert.equal(frontlinePersona.title, '团战特效导演');
  assert.ok(frontlinePersona.tags.length >= 3);

  const sniperPersona = computeHextechPersona(
    {
      sampleCount: 15,
      avgPerformanceScore: 76,
      avgPerformanceScoreDecimal: 76.2,
      avgKdaRatio: 5.4,
      avgKills: 14,
      avgDeaths: 4.5,
      avgAssists: 16,
      avgDamageShare: 0.28,
      avgDamageTakenShare: 0.14,
      avgGoldShare: 0.195,
      avgDamageConversion: 3.1,
      avgDamageConversionRatio: 1.44,
      avgKillParticipation: 0.61,
      avgDurationSec: 940,
    },
    {
      games: 15,
      wins: 11,
      losses: 4,
      winRate: 0.733,
      avgKills: 14,
      avgDeaths: 4.5,
      avgAssists: 16,
      kdaRatio: 5.4,
      streakCount: 4,
      streakType: 'win',
    },
  );
  assert.equal(sniperPersona.code, 'CSEK');
  assert.equal(sniperPersona.title, '冷血狙击猎手');
});

test('Server exposes /api/live-battle and /api/clipboard/image native poster copy bridge', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-battle-'));
  writeFileSync(
    path.join(tmpDir, 'local-data-config.json'),
    JSON.stringify({ offlineMode: true, lastFullSyncAt: null }),
  );

  let copiedDataUrl = '';
  const srv = await startHexWingServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: tmpDir,
    disableWatchers: true,
    printQr: false,
    onCopyImageDataUrl: (url) => {
      copiedDataUrl = url;
      return url.startsWith('data:image/png;base64,');
    },
  });

  try {
    const battleRes = await fetch(`${srv.localUrl}/api/live-battle`);
    assert.equal(battleRes.status, 200);
    const battleJson = (await battleRes.json()) as { battle?: { mode: string } };
    assert.ok(battleJson.battle);
    assert.equal(battleJson.battle.mode, 'empty');

    const clipRes = await fetch(`${srv.localUrl}/api/clipboard/image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }),
    });
    assert.equal(clipRes.status, 200);
    const clipJson = (await clipRes.json()) as { ok?: boolean };
    assert.equal(clipJson.ok, true);
    assert.ok(copiedDataUrl.startsWith('data:image/png;base64,'));
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseOpggAramPayload parses skill masteries, 1-15 orders, evolves, boots and core items', () => {
  const raw = {
    meta: { version: '16.24', cached_at: '2026-12-14 22:00:00' },
    data: {
      skill_masteries: [
        {
          ids: ['Q', 'W', 'E'],
          play: 10000,
          win: 5450,
          pick_rate: 0.839,
          builds: [
            {
              order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'],
              play: 7200,
              win: 3960,
              pick_rate: 0.72,
            },
          ],
        },
      ],
      skills: [
        {
          order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'],
          play: 7200,
          win: 3960,
          pick_rate: 0.72,
        },
      ],
      skill_evolves: [{ ids: ['W', 'Q', 'E'], play: 5000, win: 2600, pick_rate: 0.55 }],
      starter_items: [{ ids: [1038, 2003, 2003], play: 4000, win: 2100, pick_rate: 0.4 }],
      boots: [{ ids: [3006], play: 9000, win: 4800, pick_rate: 0.9 }],
      core_items: [{ ids: [3032, 3085, 3031], play: 3000, win: 1680, pick_rate: 0.3 }],
      last_items: [{ ids: [3036], play: 5000, win: 2700, pick_rate: 0.5 }],
      summoner_spells: [{ ids: [4, 7], play: 6000, win: 3200, pick_rate: 0.6 }],
    },
  };

  const parsed = parseOpggAramPayload(222, raw);
  assert.ok(parsed);
  assert.equal(parsed.patch, '16.24');
  assert.deepEqual(parsed.skillMasteries[0].ids, ['Q', 'W', 'E']);
  assert.equal(parsed.skillMasteries[0].builds[0].order.length, 15);
  assert.deepEqual(parsed.skillEvolves?.[0].ids, ['W', 'Q', 'E']);
  assert.equal(parsed.boots[0].id, '3006');
  assert.deepEqual(parsed.coreItems[0].ids, ['3032', '3085', '3031']);
});

test('resolveVerifiedSkills calibrates wrong guide skills, sanitizes invalid R, and allows Udyr R', () => {
  const jinxOpgg = parseOpggAramPayload(222, {
    meta: { version: '16.24' },
    data: {
      skill_masteries: [
        {
          ids: ['Q', 'W', 'E'],
          play: 10000,
          win: 5450,
          pick_rate: 0.839,
          builds: [
            {
              order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'W', 'Q', 'W', 'R', 'W', 'W', 'E', 'E'],
              play: 7000,
              win: 3800,
              pick_rate: 0.7,
            },
          ],
        },
        {
          ids: ['Q', 'E', 'W'],
          play: 1200,
          win: 600,
          pick_rate: 0.1,
          builds: [
            {
              order: ['Q', 'W', 'E', 'Q', 'Q', 'R', 'Q', 'E', 'Q', 'E', 'R', 'E', 'E', 'W', 'W'],
              play: 800,
              win: 400,
              pick_rate: 0.66,
            },
          ],
        },
      ],
      skills: [],
      starter_items: [],
      boots: [],
      core_items: [],
      last_items: [],
      summoner_spells: [],
    },
  })!;

  // Standard guide typo (Jinx 主Q副E) is auto-calibrated to dominant 83.9% OP.GG Q>W>E
  const calibrated = resolveVerifiedSkills({
    championId: 222,
    opgg: jinxOpgg,
    preferredPrimary: 'Q',
    preferredSecondary: 'E',
    isAlternatePlaystyle: false,
  });
  assert.equal(calibrated.skillText, '主Q副W');
  assert.deepEqual(calibrated.skillPriority, ['Q', 'W', 'E']);
  assert.ok(calibrated.skillCorrectionNote?.includes('校准'));
  assert.deepEqual(getNextLevelSkillHint(calibrated.skillOrder, 6), { level: 6, key: 'R' });
  assert.deepEqual(getNextLevelSkillHint(calibrated.skillOrder, 8), { level: 8, key: 'W' });

  // Invalid secondary R on non-Udyr (Ezreal 术士低音流 主Q副R) is sanitized
  const sanitized = resolveVerifiedSkills({
    championId: 81,
    opgg: jinxOpgg,
    preferredPrimary: 'Q',
    preferredSecondary: 'R',
    isAlternatePlaystyle: true,
  });
  assert.equal(sanitized.skillText, '主Q副W');
  assert.ok(sanitized.skillCorrectionNote?.includes('修正'));

  // Valid alternate playstyle preserves its explicit pair and matches OP.GG order
  const alt = resolveVerifiedSkills({
    championId: 222,
    opgg: jinxOpgg,
    preferredPrimary: 'Q',
    preferredSecondary: 'E',
    isAlternatePlaystyle: true,
  });
  assert.equal(alt.skillText, '主Q副E');
  assert.equal(alt.skillOrder?.[7], 'E');

  // Udyr (77) IS allowed to max R
  const udyr = resolveVerifiedSkills({
    championId: 77,
    opgg: null,
    preferredPrimary: 'R',
    preferredSecondary: 'W',
    isAlternatePlaystyle: false,
  });
  assert.equal(udyr.skillText, '主R副W');
});

test('buildPlaystyleOptions enforces mutual exclusion, archetype coherence, deduplicates cores, and filters components', () => {
  assert.equal(normalizeBaseItemId('126697'), '6697');
  assert.ok(getItemExclusionGroups('3078').includes('sheen'));
  assert.ok(getItemExclusionGroups('3508').includes('sheen'));
  assert.ok(getItemExclusionGroups('3036').includes('last_whisper'));
  assert.ok(getItemExclusionGroups('3033').includes('last_whisper'));

  // AP Burst Lux must NOT receive Enchanter support items or duplicate Lost Chapter items
  const luxAram: HeroHexDetail = {
    championId: 99,
    patch: '16.24',
    equipGames: 500000,
    augments: { prismatic: [], gold: [], silver: [] },
    coreBuilds: [
      {
        items: [
          { id: '6655', name: '卢登的回声', iconUrl: 'i6655', types: ['SpellDamage', 'Mana'] },
          { id: '3089', name: '灭世者的死亡之帽', iconUrl: 'i3089', types: ['SpellDamage'] },
          { id: '4645', name: '影焰', iconUrl: 'i4645', types: ['SpellDamage', 'MagicPenetration'] },
        ],
        winRate: 0.541,
        pickRate: 0.12,
        games: 15000,
      },
      // Same unordered 3-item set swapped — must be deduplicated!
      {
        items: [
          { id: '6655', name: '卢登的回声', iconUrl: 'i6655', types: ['SpellDamage', 'Mana'] },
          { id: '4645', name: '影焰', iconUrl: 'i4645', types: ['SpellDamage', 'MagicPenetration'] },
          { id: '3089', name: '灭世者的死亡之帽', iconUrl: 'i3089', types: ['SpellDamage'] },
        ],
        winRate: 0.51,
        pickRate: 0.17,
        games: 19000,
      },
      // Distinct 2nd core (Burn Lux)
      {
        items: [
          { id: '2503', name: '黯炎火炬', iconUrl: 'i2503', types: ['SpellDamage', 'Mana'] },
          { id: '4645', name: '影焰', iconUrl: 'i4645', types: ['SpellDamage', 'MagicPenetration'] },
          { id: '3089', name: '灭世者的死亡之帽', iconUrl: 'i3089', types: ['SpellDamage'] },
        ],
        winRate: 0.495,
        pickRate: 0.05,
        games: 5700,
      },
    ],
    spells: [],
    topItems: [
      { id: '6616', name: '流水法杖', iconUrl: 'i6616', winRate: 0.56, delta: 0.06, games: 4500, pickRate: 0.009, lowSample: false },
      { id: '6621', name: '黎明核心', iconUrl: 'i6621', winRate: 0.55, delta: 0.05, games: 5000, pickRate: 0.01, lowSample: false },
      { id: '3118', name: '残疫', iconUrl: 'i3118', winRate: 0.52, delta: 0.02, games: 60000, pickRate: 0.12, lowSample: false },
      { id: '4646', name: '风暴狂涌', iconUrl: 'i4646', winRate: 0.51, delta: 0.01, games: 90000, pickRate: 0.18, lowSample: false },
      { id: '3135', name: '虚空之杖', iconUrl: 'i3135', winRate: 0.505, delta: 0.005, games: 85000, pickRate: 0.17, lowSample: false },
      { id: '3137', name: '蜕生', iconUrl: 'i3137', winRate: 0.504, delta: 0.004, games: 40000, pickRate: 0.08, lowSample: false },
      { id: '4628', name: '视界专注', iconUrl: 'i4628', winRate: 0.502, delta: 0.002, games: 70000, pickRate: 0.14, lowSample: false },
      { id: '2504', name: '败魔', iconUrl: 'i2504', winRate: 0.54, delta: 0.04, games: 3000, pickRate: 0.006, lowSample: false },
    ],
    boots: [
      { id: '3020', name: '法师之靴', iconUrl: 'i3020', winRate: 0.49, delta: 0, games: 380000, pickRate: 0.76, lowSample: false },
    ],
  };

  const opts = buildPlaystyleOptions(luxAram, null, null, undefined, {
    preferDataFirst: true,
    championId: 99,
  });
  assert.equal(opts.length, 2);
  // #2 should be the distinct 黯炎火炬 core, NOT the swapped 卢登+影焰+帽子 duplicate
  assert.equal(opts[1].items[0].id, '2503');
  const build1Ids = opts[0].items.map((i) => String(i.id));
  assert.equal(build1Ids.includes('6616'), false, 'AP Lux must not get Enchanter 流水法杖');
  assert.equal(build1Ids.includes('6621'), false, 'AP Lux must not get Enchanter 黎明核心');
  assert.equal(build1Ids.includes('2504'), false, 'AP Lux must not get Tank 败魔');
  assert.equal(build1Ids.includes('3118'), false, 'AP Lux with 卢登 must not stack 2nd Lost Chapter item 残疫');
  // Mutual exclusion: must not put both 虚空之杖(3135) and 蜕生(3137) in the same 6-slot build
  assert.ok(!(build1Ids.includes('3135') && build1Ids.includes('3137')));
  assert.equal(opts[0].boots?.[0]?.id, '3020');
});

test('extractCompactBootsAndStarters, computeItemRecommendationScore, cleanRiotRichText, and parseRichGuideNote work accurately', () => {
  const { heroBoots, heroStarters } = extractCompactBootsAndStarters(
    {
      '81': {
        '3008': { games: 240000, wins: 120000, win_rate: 0.5 },
        '3158': { games: 370000, wins: 168000, win_rate: 0.454 },
        '1001': { games: 130000, wins: 60000, win_rate: 0.46 }, // Basic 300g boots excluded
        '3177': { games: 180000, wins: 88000, win_rate: 0.488 },
      },
    },
    {
      '3008': { name: '暴食胫甲', total: 1100, types: ['Boots', 'LifeSteal'] },
      '3158': { name: '明朗之靴', total: 900, types: ['Boots'] },
      '1001': { name: '鞋子', total: 300, types: ['Boots'] },
      '3177': { name: '守护者之刃', total: 950, types: ['Damage', 'Lane'] },
    },
  );
  assert.equal(heroBoots['81'].length, 2);
  assert.equal(heroStarters['81'][0].id, '3177');

  // High-pick mainstream item beats low-pick 0.3% survivorship-bias anomaly
  const mainstreamScore = computeItemRecommendationScore(0.486, 120000, 0.47, 1500000);
  const flukeScore = computeItemRecommendationScore(0.494, 5000, 0.47, 1500000);
  assert.ok(mainstreamScore > flukeScore);

  const cleaned = cleanRiotRichText(
    '<mainText><stats><attention>75</attention>攻击力<br><attention>25%</attention>暴击几率</stats><br><passive>无尽</passive>暴击伤害提升。</mainText>',
  );
  assert.equal(cleaned.statsText, '75攻击力 · 25%暴击几率');
  assert.ok(cleaned.description?.includes('【无尽】'));

  const parsedLines = parseRichGuideNote(
    '**核心推荐**\n可出 ![装备:无尽之刃](https://example.com/3031.png) 提升暴击',
  );
  assert.equal(parsedLines.length, 2);
  assert.deepEqual(parsedLines[0][0], { type: 'bold', value: '核心推荐' });
  assert.deepEqual(parsedLines[1][1], {
    type: 'item',
    name: '无尽之刃',
    url: 'https://example.com/3031.png',
  });
});

test('Server /api/heroes/:id/modules returns unified playstyles and /api/local-data/status exposes auto-refresh metadata', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-modules-'));
  writeFileSync(
    path.join(tmpDir, 'local-data-config.json'),
    JSON.stringify({ offlineMode: true, lastFullSyncAt: null }),
  );
  const srv = await startHexWingServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: tmpDir,
    disableWatchers: true,
    printQr: false,
  });
  try {
    const modRes = await fetch(`${srv.localUrl}/api/heroes/901/modules`);
    assert.equal(modRes.status, 200);
    const modJson = (await modRes.json()) as {
      championId: number;
      ddragonVersion?: string;
      playstyles?: unknown[];
    };
    assert.equal(modJson.championId, 901);
    assert.ok(modJson.ddragonVersion);
    assert.ok(Array.isArray(modJson.playstyles));

    const stRes = await fetch(`${srv.localUrl}/api/local-data/status`);
    assert.equal(stRes.status, 200);
    const stJson = (await stRes.json()) as {
      status: { autoRefreshIntervalMin?: number; opggCachedCount?: number };
    };
    assert.equal(stJson.status.autoRefreshIntervalMin, 30);
    assert.equal(typeof stJson.status.opggCachedCount, 'number');
  } finally {
    await srv.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HexDataStore.mergeCherryAugments ignores Arena (<1000) IDs and matchAugmentChoices preserves hero winRates & fuzzy/desc recovery', async () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-aug-dedup-'));
  try {
    const store = new HexDataStore(tmpDir);
    store.setOfflineMode(true);
    await store.init();

    // Feed mixed CommunityDragon payload containing both Arena (<1000) and Hextech ARAM (>=1000) entries
    store.mergeCherryAugments([
      {
        id: 46,
        nameTRA: '炼狱龙魂',
        rarity: 'kSilver',
        augmentSmallIconPath: '/lol-game-data/assets/ASSETS/UX/Cherry/Augments/Icons/InfernalSoul_small.png',
      },
      {
        id: 1046,
        nameTRA: '炼狱龙魂',
        rarity: 'kSilver',
      },
      {
        id: 205,
        nameTRA: '物理转魔法',
        rarity: 'kSilver',
      },
      {
        id: 1205,
        nameTRA: '物理转魔法',
        rarity: 'kSilver',
      },
    ]);

    const allMeta = store.getAllAugmentMeta();
    assert.equal(allMeta.some((a) => a.id === '46'), false);
    assert.equal(allMeta.some((a) => a.id === '205'), false);
    const infernal = allMeta.find((a) => a.id === '1046');
    assert.ok(infernal);
    // Borrowed fallback icon from Arena counterpart cleanly!
    assert.ok(infernal.iconUrl?.includes('infernalsoul_small.png'));

    // Even if legacy global list still contains Arena IDs (<1000) AND same-name variants (1322 vs 3004),
    // matchAugmentChoices MUST pick the hero's canonical AramHex entry with real winRate and NEVER drop fuzzy matches!
    const maokaiDetail: HeroHexDetail = {
      championId: 57,
      patch: '16.24',
      heroWinRate: 0.495,
      augments: {
        prismatic: [],
        gold: [
          {
            id: '1180',
            name: '超强大脑',
            rarity: 'gold',
            winRate: 0.469,
            delta: -0.026,
            games: 4200,
            lowSample: false,
            tier: 'C',
            isMustPick: false,
            isTrap: true,
          },
          {
            id: '1072',
            name: '炽烈黎明',
            rarity: 'gold',
            winRate: 0.4835,
            delta: -0.0115,
            games: 5100,
            lowSample: false,
            tier: 'B',
            isMustPick: false,
            isTrap: false,
          },
          {
            id: '3004',
            name: '罪恶快感！',
            rarity: 'gold',
            winRate: 0.4856,
            delta: -0.0094,
            games: 6300,
            lowSample: false,
            tier: 'B',
            isMustPick: false,
            isTrap: false,
          },
          {
            id: '2114',
            name: '鲨鱼诱饵',
            rarity: 'gold',
            winRate: 0.471,
            delta: -0.024,
            games: 3100,
            lowSample: false,
            tier: 'B',
            isMustPick: false,
            isTrap: false,
          },
          {
            id: '3055',
            name: '鼓声暴起 低音轰鸣',
            rarity: 'gold',
            winRate: 0.503,
            delta: 0.008,
            games: 7500,
            lowSample: false,
            tier: 'A',
            isMustPick: false,
            isTrap: false,
          },
        ],
        silver: [
          {
            id: '1205',
            name: '物理转魔法',
            rarity: 'silver',
            winRate: 0.471,
            delta: -0.024,
            games: 4000,
            lowSample: false,
            tier: 'B',
            isMustPick: false,
            isTrap: false,
          },
          {
            id: '1046',
            name: '炼狱龙魂',
            rarity: 'silver',
            winRate: 0.4868,
            delta: -0.0082,
            games: 8000,
            lowSample: false,
            tier: 'B',
            isMustPick: false,
            isTrap: false,
          },
        ],
      },
      coreBuilds: [],
      spells: [],
      topItems: [],
    };

    const pollutedGlobal = [
      { id: '180', name: '超强大脑', rarity: 'gold' as const },
      { id: '1180', name: '超强大脑', rarity: 'gold' as const },
      { id: '72', name: '炽烈黎明', rarity: 'gold' as const },
      { id: '1072', name: '炽烈黎明', rarity: 'gold' as const },
      { id: '1322', name: '罪恶快感', rarity: 'gold' as const },
      { id: '3004', name: '罪恶快感！', rarity: 'gold' as const },
      { id: '46', name: '炼狱龙魂', rarity: 'silver' as const },
      { id: '1046', name: '炼狱龙魂', rarity: 'silver' as const },
      { id: '205', name: '物理转魔法', rarity: 'silver' as const },
      { id: '1205', name: '物理转魔法', rarity: 'silver' as const },
    ];

    // Real 4-card log scenario from 2560x1600 (16:10): slot 0 had garbled "罪 恶 快 ， ！" + clean description!
    const res4 = matchAugmentChoices(
      [
        { text: '罪 恶 快 ， ！', cx: 0.179, cy: 0.25, dxH: -0.513, slotHint: 0, layoutHint: 4 },
        { text: '将 一 个 召 唤 师 技 能 替 换 为 罪 恶 快 感 ！', cx: 0.179, cy: 0.72, dxH: -0.513, slotHint: 0, layoutHint: 4 },
        { text: '鲨 鱼 诱 饵', cx: 0.393, cy: 0.25, dxH: -0.171, slotHint: 1, layoutHint: 4 },
        { text: '鼓 声 暴 起 低 音 轰 鸣', cx: 0.607, cy: 0.25, dxH: 0.171, slotHint: 2, layoutHint: 4 },
        { text: '炽 烈 黎 明', cx: 0.821, cy: 0.25, dxH: 0.513, slotHint: 3, layoutHint: 4 },
      ],
      maokaiDetail,
      null,
      { minConfidence: 0.58, allAugments: pollutedGlobal, windowRect: { x: 0, y: 0, w: 2560, h: 1600 } },
    );

    assert.equal(res4.cardCount, 4);
    assert.equal(res4.choices.length, 4);
    assert.equal(res4.choices[0].augmentId, '3004');
    assert.equal(res4.choices[0].winRate, 0.4856);
    assert.equal(res4.choices[3].augmentId, '1072');
    assert.equal(res4.choices[3].winRate, 0.4835);
    assert.equal(res4.choices[2].recommended, true);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Hextech-only scoring strictly excludes Ranked/Normal/Arena/Classic ARAM from MMR, averages, side split, and scouting', () => {
  assert.equal(isHextechAramGame(2400, 'KIWI'), true);
  assert.equal(isHextechAramGame(450, 'ARAM'), false);
  assert.equal(isHextechAramGame(420, 'CLASSIC'), false);
  assert.equal(isHextechAramGame(1700, 'CHERRY'), false);

  // Player with ONLY Ranked + Classic ARAM + Arena (0 Hextech ARAM games) must NOT get a fabricated Hextech MMR!
  const nonHexOnly = buildSummonerProfile(
    { puuid: 'nonhex-1', gameName: '排位专精', tagLine: '1111', platformId: 'HN1' },
    [
      {
        gameId: 9101,
        platformId: 'HN1',
        queueId: 420,
        gameMode: 'CLASSIC',
        gameDuration: 1800,
        gameCreation: 5000,
        participants: [{ championId: 157, stats: { win: true, kills: 15, deaths: 2, assists: 10 } }],
      },
      {
        gameId: 9102,
        platformId: 'HN1',
        queueId: 450,
        gameMode: 'ARAM',
        gameDuration: 1100,
        gameCreation: 4000,
        participants: [{ championId: 81, stats: { win: true, kills: 14, deaths: 3, assists: 20 } }],
      },
      {
        gameId: 9103,
        platformId: 'HN1',
        queueId: 1700,
        gameMode: 'CHERRY',
        gameDuration: 900,
        gameCreation: 3000,
        participants: [{ championId: 24, stats: { win: true, kills: 10, deaths: 2, assists: 6 } }],
      },
    ],
    '16.24.1',
    { queues: [{ queueType: 'RANKED_SOLO_5x5', tier: 'DIAMOND', division: 'II', leaguePoints: 50, wins: 40, losses: 30 }] },
  );

  assert.equal(nonHexOnly.summoner?.platformId, 'HN1');
  assert.equal(nonHexOnly.summoner?.regionName, '艾欧尼亚');
  assert.equal(nonHexOnly.hextech?.games, 0);
  assert.equal(nonHexOnly.excludedNonHextechCount, 3);
  assert.equal(nonHexOnly.mmrEstimate, undefined);
  assert.equal(nonHexOnly.persona, undefined);
  assert.equal(nonHexOnly.topChampions.length, 0);

  // Mixed profile: 1 Hextech ARAM game + 2 Ranked/Classic ARAM games -> enrichProfileWithMatchDetails MUST ONLY count the 1 Hextech game!
  const mixedBase = buildSummonerProfile(
    { puuid: 'mix-1', gameName: '混合玩家', tagLine: '2222', platformId: 'TJ100' },
    [
      {
        gameId: 9201,
        platformId: 'TJ100',
        queueId: 2400,
        gameMode: 'KIWI',
        gameDuration: 900,
        gameCreation: 6000,
        participants: [{ championId: 57, teamId: 100, stats: { win: true, kills: 8, deaths: 4, assists: 20 } }],
      },
      {
        gameId: 9202,
        platformId: 'TJ100',
        queueId: 420,
        gameMode: 'CLASSIC',
        gameDuration: 2100,
        gameCreation: 5000,
        participants: [{ championId: 11, teamId: 200, stats: { win: false, kills: 1, deaths: 12, assists: 2 } }],
      },
      {
        gameId: 9203,
        platformId: 'TJ100',
        queueId: 450,
        gameMode: 'ARAM',
        gameDuration: 1000,
        gameCreation: 4000,
        participants: [{ championId: 81, teamId: 200, stats: { win: false, kills: 2, deaths: 10, assists: 5 } }],
      },
    ],
    '16.24.1',
  );
  assert.equal(mixedBase.summoner?.regionName, '联盟一区');
  assert.equal(mixedBase.hextech?.games, 1);
  assert.equal(mixedBase.hextech?.wins, 1);
  assert.equal(mixedBase.excludedNonHextechCount, 2);
  assert.equal(mixedBase.topChampions.length, 1);
  assert.equal(mixedBase.topChampions[0].championId, 57);

  const mkDet = (gid: number, qid: number, teamId: 100 | 200, champId: number, win: boolean) =>
    buildMatchDetail(
      {
        gameId: gid,
        queueId: qid,
        gameDuration: 900,
        gameCreation: 6000,
        participants: [
          {
            participantId: 1,
            teamId,
            championId: champId,
            stats: { win, kills: win ? 10 : 1, deaths: win ? 3 : 12, assists: win ? 20 : 1, totalDamageDealtToChampions: win ? 40000 : 8000, totalDamageTaken: 20000, goldEarned: 15000 },
          },
          {
            participantId: 6,
            teamId: teamId === 100 ? 200 : 100,
            championId: 62,
            stats: { win: !win, kills: 5, deaths: 5, assists: 5, totalDamageDealtToChampions: 20000, totalDamageTaken: 20000, goldEarned: 14000 },
          },
        ],
        participantIdentities: [
          { participantId: 1, player: { gameName: '混合玩家', tagLine: '2222', puuid: 'mix-1' } },
          { participantId: 6, player: { gameName: '对手', tagLine: '9999', puuid: 'opp-1' } },
        ],
      },
      { puuid: 'mix-1' },
      undefined,
      new Map([['opp-1', { mmr: qid === 2400 ? 2100 : 900, tierCn: '钻石 IV' }]]),
    )!;

  const enriched = enrichProfileWithMatchDetails(
    mixedBase,
    new Map([
      [9201, mkDet(9201, 2400, 100, 57, true)],
      [9202, mkDet(9202, 420, 200, 11, false)],
      [9203, mkDet(9203, 450, 200, 81, false)],
    ]),
  );

  assert.equal(enriched.performanceAverages?.sampleCount, 1);
  assert.equal(enriched.sideSplit?.blue.games, 1);
  assert.equal(enriched.sideSplit?.red.games, 0);
  assert.equal(enriched.highlightMatch?.gameId, 9201);
  assert.equal(enriched.mmrEstimate?.scoredGames, 1);

  // Scouting estimation must ignore non-Hextech games (420/450/1700)
  const scoutEst = estimatePlayerMmrFromHistoryAndRank(
    [],
    [
      { gameId: 1, queueId: 420, gameDuration: 1800, participants: [{ championId: 11, stats: { win: false, kills: 0, deaths: 15, assists: 0 } }] },
      { gameId: 2, queueId: 450, gameDuration: 1000, participants: [{ championId: 81, stats: { win: false, kills: 1, deaths: 12, assists: 2 } }] },
    ],
    undefined,
    1800,
  );
  assert.equal(scoutEst.games, undefined);
  assert.equal(scoutEst.mmr, 1800);
});

test('Region registry, SavedAccountStore multi-region binding, and cross-region cached profiles work end-to-end', async () => {
  assert.equal(normalizePlatformId('HN1_NEW'), 'HN1');
  assert.equal(resolveRegionInfo('HN1')?.regionName, '艾欧尼亚');
  assert.equal(resolveRegionInfo('TJ100')?.regionName, '联盟一区');
  assert.equal(resolveRegionInfo('BGP2')?.regionName, '峡谷之巅');
  assert.equal(resolveRegionInfo('TENCENT'), null);
  assert.equal(isSameRegion('hn1', 'HN1_NEW'), true);
  assert.equal(isSameRegion('HN1', 'TJ100'), false);
  assert.equal(normalizeRiotIdQuery('提莫 ＃ 12345 '), '提莫#12345');

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'hexwing-accounts-'));
  try {
    const store = new SavedAccountStore(tmpDir);
    await store.init();

    // Same Riot ID on TWO different servers MUST coexist without overwriting each other!
    await store.upsert({ label: '测试号#1234', query: '测试号#1234', platformId: 'HN1', note: '电一大号' });
    const list = await store.upsert({ label: '测试号#1234', query: '测试号#1234', platformId: 'TJ100', note: '联一小号' });
    assert.equal(list.length, 2);
    assert.ok(list.some((a) => a.platformId === 'HN1' && a.regionName === '艾欧尼亚'));
    assert.ok(list.some((a) => a.platformId === 'TJ100' && a.regionName === '联盟一区'));

    // Migrate legacy unbound account & bind its region
    const afterMig = await store.migrateLegacy([{ label: '老收藏#9999', query: '老收藏#9999' }]);
    const legacyAcc = afterMig.find((a) => a.label === '老收藏#9999');
    assert.ok(legacyAcc);
    assert.equal(legacyAcc.platformId, undefined);
    const afterBind = await store.updateAccount(legacyAcc.id, { platformId: 'BGP2' });
    assert.equal(afterBind.find((a) => a.label === '老收藏#9999')?.regionName, '峡谷之巅');

    // Per-region profile cache isolation in SummonerStatsStore
    const statsStore = new SummonerStatsStore(tmpDir);
    await statsStore.init();
    const profHn1 = buildSummonerProfile(
      { puuid: 'p-hn1', gameName: '测试号', tagLine: '1234', platformId: 'HN1' },
      [{ gameId: 1, platformId: 'HN1', queueId: 2400, gameDuration: 900, gameCreation: 1000, participants: [{ championId: 57, stats: { win: true, kills: 10, deaths: 3, assists: 15 } }] }],
    );
    const profTj100 = buildSummonerProfile(
      { puuid: 'p-tj100', gameName: '测试号', tagLine: '1234', platformId: 'TJ100' },
      [{ gameId: 2, platformId: 'TJ100', queueId: 2400, gameDuration: 900, gameCreation: 1000, participants: [{ championId: 40, stats: { win: false, kills: 2, deaths: 9, assists: 10 } }] }],
    );
    await statsStore.saveAccountProfileSnapshot(profHn1);
    await statsStore.saveAccountProfileSnapshot(profTj100);

    const hitHn1 = await statsStore.getCachedAccountProfile({ query: '测试号#1234', platformId: 'HN1' });
    const hitTj100 = await statsStore.getCachedAccountProfile({ query: '测试号#1234', platformId: 'TJ100' });
    assert.equal(hitHn1?.summoner?.regionName, '艾欧尼亚');
    assert.equal(hitHn1?.hextech?.wins, 1);
    assert.equal(hitTj100?.summoner?.regionName, '联盟一区');
    assert.equal(hitTj100?.hextech?.wins, 0);

    // Offline lookup MUST synthesize a teammate's profile from cached 10-player match details even when LCU is closed!
    const cachedDet = buildMatchDetail(
      {
        gameId: 88991,
        queueId: 2400,
        gameMode: 'KIWI',
        gameDuration: 960,
        gameCreation: 1734100000000,
        participants: [
          {
            participantId: 1,
            teamId: 100,
            championId: 17,
            stats: {
              win: true,
              kills: 14,
              deaths: 4,
              assists: 18,
              totalDamageDealtToChampions: 42000,
              totalDamageTaken: 16000,
              goldEarned: 16500,
              playerAugment1: 1048,
            },
          },
          {
            participantId: 6,
            teamId: 200,
            championId: 81,
            stats: {
              win: false,
              kills: 6,
              deaths: 10,
              assists: 11,
              totalDamageDealtToChampions: 24000,
              totalDamageTaken: 21000,
              goldEarned: 13500,
            },
          },
        ],
        participantIdentities: [
          { participantId: 1, player: { gameName: '提莫', tagLine: '12345', puuid: 'teemo-puuid' } },
          { participantId: 6, player: { gameName: '对手示例', tagLine: '54321', puuid: 'opp-puuid' } },
        ],
      },
      { puuid: 'opp-puuid' },
      new Map([['1048', { name: '珠光护手', rarity: 'prismatic', iconUrl: '/api/ddragon-img?url=test' }]]),
      new Map([
        ['teemo-puuid', { mmr: 1960, tierCn: '翡翠 I' }],
        ['opp-puuid', { mmr: 1820, tierCn: '翡翠 III' }],
      ]),
    )!;
    await statsStore.saveMatchDetail(cachedDet);

    const offlineTeemo = await statsStore.getCachedAccountProfile({
      query: '提莫#12345',
      platformId: 'HN1',
      ddragonVersion: '16.24.1',
    });
    assert.ok(offlineTeemo);
    assert.equal(offlineTeemo.summoner?.displayName, '提莫#12345');
    assert.equal(offlineTeemo.summoner?.regionName, '艾欧尼亚');
    assert.equal(offlineTeemo.hextech?.games, 1);
    assert.equal(offlineTeemo.recentMatches[0]?.augments?.[0]?.iconUrl, '/api/ddragon-img?url=test');

    // Recover real Riot ID from match participantIdentities if CN LCU returns blank name fields
    const recoveredNameProfile = buildSummonerProfile(
      { puuid: 'teemo-puuid', platformId: 'HN1' },
      [
        {
          gameId: 88992,
          platformId: 'HN1',
          queueId: 2400,
          gameDuration: 900,
          gameCreation: 2000,
          participants: [{ participantId: 1, championId: 17, stats: { win: true, kills: 10, deaths: 3, assists: 12 } }],
          participantIdentities: [{ participantId: 1, player: { puuid: 'teemo-puuid', gameName: '提莫', tagLine: '12345' } }],
        },
      ],
    );
    assert.equal(recoveredNameProfile.summoner?.displayName, '提莫#12345');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
