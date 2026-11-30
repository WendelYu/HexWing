import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChampionInfo, SiteConfig } from '../shared/types.js';
import { buildSiteUrl, toKebabSlug, validateUrlTemplate } from '../shared/urlBuilder.js';
import { ChampionRegistry } from '../server/champions.js';
import { parseLcuCommandLine, parseLockfile } from '../server/lol/lcu.js';
import { LiveStateManager } from '../server/state.js';
import { compareSemver } from '../server/updater.js';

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

test('LiveStateManager enforces priority Simulated > InGame > ChampSelect > Idle and deduplicates', () => {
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

  // Simulated overrides InGame
  manager.setSimulation({
    enabled: true,
    phase: 'ChampSelect',
    championId: 136,
    benchChampionIds: [901],
  });
  assert.equal(manager.getState().phase, 'Simulated');
  assert.equal(manager.getState().currentChampionId, 136);

  // Clearing simulation restores InGame
  manager.clearSimulation();
  assert.equal(manager.getState().phase, 'InGame');
  assert.equal(manager.getState().currentChampionId, 62);
});

test('compareSemver orders versions accurately across v-prefix and multi-digit segments', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('v1.0.1', '1.0.0') > 0, true);
  assert.equal(compareSemver('1.10.0', '1.2.0') > 0, true);
  assert.equal(compareSemver('1.0.0', '2.0.0') < 0, true);
  assert.equal(compareSemver('v1.2.0-beta.1', '1.2.0'), 0);
});
