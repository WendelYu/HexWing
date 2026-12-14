import { ChevronRight, Sparkles, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getNextLevelSkillHint, synthesizeSkillOrder } from '../../../shared/buildGuides';
import type {
  ChampionSpellMeta,
  OpggHeroBuildData,
  PlaystyleOptionPayload,
  SkillKey,
} from '../../../shared/types';

interface SkillOrderCardProps {
  activeOption: PlaystyleOptionPayload | null;
  opgg?: OpggHeroBuildData | null;
  championSpells?: ChampionSpellMeta[];
  playerLevel?: number | null;
}

const ALL_ROWS: SkillKey[] = ['Q', 'W', 'E', 'R'];
const LEVELS = Array.from({ length: 15 }, (_, i) => i + 1);

export function SkillOrderCard({
  activeOption,
  opgg,
  championSpells,
  playerLevel,
}: SkillOrderCardProps) {
  const [selectedMasteryIdx, setSelectedMasteryIdx] = useState<number | null>(null);
  const [hoveredKey, setHoveredKey] = useState<SkillKey | null>(null);

  useEffect(() => {
    setSelectedMasteryIdx(null);
  }, [activeOption?.id]);

  const spellByKey = useMemo(() => {
    const map = new Map<SkillKey, ChampionSpellMeta>();
    for (const sp of championSpells ?? []) {
      map.set(sp.key, sp);
    }
    return map;
  }, [championSpells]);

  const masteries = opgg?.skillMasteries ?? [];
  const chosenMastery =
    selectedMasteryIdx !== null && masteries[selectedMasteryIdx]
      ? masteries[selectedMasteryIdx]
      : null;

  const priority: SkillKey[] = useMemo(() => {
    if (chosenMastery?.ids?.length) return chosenMastery.ids;
    if (activeOption?.skillPriority?.length) return activeOption.skillPriority;
    if (masteries[0]?.ids?.length) return masteries[0].ids;
    return [];
  }, [activeOption?.skillPriority, chosenMastery, masteries]);

  const skillOrder: SkillKey[] = useMemo(() => {
    if (chosenMastery?.builds?.[0]?.order?.length) return chosenMastery.builds[0].order;
    if (activeOption?.skillOrder?.length) return activeOption.skillOrder;
    if (opgg?.skillOrders?.[0]?.order?.length) return opgg.skillOrders[0].order;
    if (priority.length >= 2) return synthesizeSkillOrder(priority);
    return [];
  }, [activeOption?.skillOrder, chosenMastery, opgg?.skillOrders, priority]);

  const displayWinRate = chosenMastery?.winRate ?? activeOption?.skillWinRate ?? masteries[0]?.winRate;
  const displayPickRate = chosenMastery?.pickRate ?? activeOption?.skillPickRate ?? masteries[0]?.pickRate;
  const evolveOrder = activeOption?.skillEvolve ?? opgg?.skillEvolves?.[0]?.ids;
  const nextHint = getNextLevelSkillHint(skillOrder, playerLevel);
  const enh1 = activeOption?.enhanceFirstSkill || '';
  const enh2 = activeOption?.enhanceSecondSkill || '';

  if (priority.length === 0 && skillOrder.length === 0 && !enh1 && !enh2) {
    return null;
  }

  const hoveredSpell = hoveredKey ? spellByKey.get(hoveredKey) : null;

  return (
    <section className="home-card wb-skill-card">
      <div className="wb-card-head">
        <div className="wb-card-title">
          <Zap size={15} color="#facc15" />
          <strong>技能加点推荐与 1~15 级路线</strong>
          {opgg?.patch && (
            <span className="sk-source-pill">OP.GG {opgg.patch} 实测</span>
          )}
        </div>

        <div className="sk-head-right">
          {nextHint && typeof playerLevel === 'number' && playerLevel > 0 && (
            <span className={`sk-live-next key-${nextHint.key.toLowerCase()}`}>
              当前 Lv.{nextHint.level} 升 <b>{nextHint.key}</b>
            </span>
          )}
          {typeof displayPickRate === 'number' && displayPickRate > 0 && (
            <span className="sk-stat-pill">
              选用 <b>{(displayPickRate * 100).toFixed(1)}%</b>
            </span>
          )}
          {typeof displayWinRate === 'number' && displayWinRate > 0 && (
            <span className={`sk-stat-pill wr ${displayWinRate >= 0.5 ? 'pos' : ''}`}>
              胜率 <b>{(displayWinRate * 100).toFixed(1)}%</b>
            </span>
          )}
        </div>
      </div>

      {/* Skill Max Priority Strip with Real Icons */}
      {priority.length > 0 && (
        <div className="sk-priority-row">
          <div className="sk-priority-chain">
            {priority.map((key, idx) => {
              const meta = spellByKey.get(key);
              const roleLabel = idx === 0 ? '主升' : idx === 1 ? '副升' : '最后';
              return (
                <div key={`${key}-${idx}`} className="sk-chain-step">
                  {idx > 0 && <ChevronRight size={15} className="sk-chain-arrow" />}
                  <div
                    className={`sk-priority-node key-${key.toLowerCase()} ${idx === 0 ? 'is-primary' : ''}`}
                    onMouseEnter={() => setHoveredKey(key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  >
                    <div className="sk-icon-box">
                      {meta?.iconUrl ? (
                        <img src={meta.iconUrl} alt={meta.name} loading="lazy" />
                      ) : (
                        <span className="sk-icon-fallback">{key}</span>
                      )}
                      <span className={`sk-keycap key-${key.toLowerCase()}`}>{key}</span>
                    </div>
                    <div className="sk-node-meta">
                      <span className="sk-role-tag">{roleLabel}</span>
                      <span className="sk-spell-name">{meta?.name || `${key}技能`}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {evolveOrder && evolveOrder.length > 0 && (
            <div className="sk-evolve-pill" title="技能进化 / 升级优先级">
              <Sparkles size={11} />
              <span>进化顺序</span>
              <b>{evolveOrder.join(' ▸ ')}</b>
            </div>
          )}
        </div>
      )}

      {/* Auto-calibration note when telemetry corrected an outdated guide */}
      {activeOption?.skillCorrectionNote && selectedMasteryIdx === null && (
        <div className="sk-calibration-banner">
          <Sparkles size={12} />
          <span>{activeOption.skillCorrectionNote}</span>
        </div>
      )}

      {/* Alternative skill priority tabs if OP.GG has multiple viable paths (>= 10% pick rate) */}
      {masteries.length > 1 && masteries[1].pickRate >= 0.1 && (
        <div className="sk-variant-tabs">
          <span className="sk-variant-label">可选路线：</span>
          {masteries.slice(0, 3).map((m, idx) => {
            const isSelected =
              selectedMasteryIdx !== null
                ? selectedMasteryIdx === idx
                : m.ids[0] === priority[0] && m.ids[1] === priority[1];
            return (
              <button
                key={m.ids.join('-')}
                type="button"
                className={`sk-variant-btn ${isSelected ? 'active' : ''}`}
                onClick={() => setSelectedMasteryIdx(idx)}
              >
                <span>主{m.ids[0]}副{m.ids[1]}</span>
                <em>{(m.pickRate * 100).toFixed(0)}%选 · {(m.winRate * 100).toFixed(1)}%胜</em>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Lv.1 -> Lv.15 Leveling Matrix */}
      {skillOrder.length > 0 && (
        <div className="sk-matrix-wrap">
          <div className="sk-matrix">
            <div className="sk-matrix-header">
              <span className="sk-matrix-corner">技能</span>
              {LEVELS.map((lvl) => (
                <span
                  key={lvl}
                  className={`sk-lvl-head ${playerLevel === lvl ? 'is-live' : ''}`}
                >
                  {lvl}
                </span>
              ))}
            </div>
            {ALL_ROWS.map((rowKey) => {
              const meta = spellByKey.get(rowKey);
              return (
                <div
                  key={rowKey}
                  className={`sk-matrix-row key-${rowKey.toLowerCase()}`}
                  onMouseEnter={() => setHoveredKey(rowKey)}
                  onMouseLeave={() => setHoveredKey(null)}
                >
                  <div className="sk-row-label" title={meta ? `${rowKey} · ${meta.name}` : rowKey}>
                    {meta?.iconUrl && (
                      <img src={meta.iconUrl} alt={meta.name} className="sk-row-mini-icon" />
                    )}
                    <span className={`sk-row-key key-${rowKey.toLowerCase()}`}>{rowKey}</span>
                  </div>
                  {LEVELS.map((lvl) => {
                    const hit = skillOrder[lvl - 1] === rowKey;
                    const isLiveCol = playerLevel === lvl;
                    return (
                      <div
                        key={lvl}
                        className={`sk-cell ${hit ? `hit key-${rowKey.toLowerCase()}` : ''} ${isLiveCol ? 'is-live' : ''}`}
                        title={hit ? `Lv.${lvl} 升级 ${rowKey}${meta ? `（${meta.name}）` : ''}` : undefined}
                      >
                        {hit ? rowKey : ''}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Hover Spell Description Preview Bar */}
      {hoveredSpell && (
        <div className="sk-hover-detail">
          <img src={hoveredSpell.iconUrl} alt={hoveredSpell.name} />
          <div className="sk-hover-text">
            <div className="sk-hover-top">
              <strong>
                [{hoveredSpell.key}] {hoveredSpell.name}
              </strong>
              {hoveredSpell.cooldown && (
                <span className="sk-hover-cd">冷却 {hoveredSpell.cooldown}s</span>
              )}
            </div>
            {hoveredSpell.description && <p>{hoveredSpell.description}</p>}
          </div>
        </div>
      )}

      {/* Pentakill (五杀摇滚) 1级 / 18级 Augment Enhancement Strip */}
      {(enh1 || enh2) && (
        <div className="cw-enhance-banner">
          <span className="cw-enhance-title">⚡ 五杀摇滚 · 专属强化技能</span>
          <div className="cw-enhance-keys">
            {enh1 && (
              <span className={`cw-enhance-key ${(playerLevel ?? 0) <= 4 ? 'active-now' : ''}`}>
                1级强化 <b>{enh1}</b>
              </span>
            )}
            {enh2 && (
              <span className={`cw-enhance-key ${(playerLevel ?? 0) >= 17 ? 'active-now' : ''}`}>
                18级强化 <b>{enh2}</b>
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
