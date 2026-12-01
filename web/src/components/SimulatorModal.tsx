import { Dices, PowerOff, X } from 'lucide-react';
import { useState } from 'react';
import type { AugmentRarity, ChampionInfo, LiveState, RaritySource } from '../../../shared/types';

interface SimulatorModalProps {
  state: LiveState;
  champions: ChampionInfo[];
  championMap: Map<number, ChampionInfo>;
  onClose: () => void;
  onRandomSim: () => Promise<void>;
  onUpdateSim: (payload: {
    enabled: boolean;
    phase?: 'ChampSelect' | 'InGame';
    championId?: number | null;
    benchChampionIds?: number[];
  }) => Promise<void>;
  onStopSim: () => Promise<void>;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => Promise<void>;
  onSetAutoDetect: (enabled: boolean) => Promise<void>;
  onSimulateOcr: (rarity?: AugmentRarity) => Promise<void>;
  onToggleOverlay: (visible: boolean) => Promise<void>;
  onToggleAutoOcr: (enabled: boolean) => Promise<void>;
  onOpenOcrSetup: () => void;
}

export function SimulatorModal({
  state,
  champions,
  championMap,
  onClose,
  onRandomSim,
  onUpdateSim,
  onStopSim,
  onSetRarity,
  onSetAutoDetect,
  onSimulateOcr,
  onToggleOverlay,
  onToggleAutoOcr,
  onOpenOcrSetup,
}: SimulatorModalProps) {
  const [selectedChampId, setSelectedChampId] = useState<number>(
    state.currentChampionId ?? champions.find((c) => c.id === 901)?.id ?? champions[0]?.id ?? 901,
  );
  const [phase, setPhase] = useState<'ChampSelect' | 'InGame'>('ChampSelect');
  const [benchQuery, setBenchQuery] = useState('');

  const addBenchHero = async (id: number) => {
    const nextBench = Array.from(new Set([...state.benchChampionIds, id])).filter(
      (b) => b !== selectedChampId,
    );
    await onUpdateSim({
      enabled: true,
      phase,
      championId: selectedChampId,
      benchChampionIds: nextBench,
    });
  };

  const removeBenchHero = async (id: number) => {
    const nextBench = state.benchChampionIds.filter((b) => b !== id);
    await onUpdateSim({
      enabled: true,
      phase,
      championId: selectedChampId,
      benchChampionIds: nextBench,
    });
  };

  const matchingBenchCandidates = benchQuery.trim()
    ? champions
        .filter((c) => {
          const q = benchQuery.trim().toLowerCase();
          return (
            c.zhName.toLowerCase().includes(q) ||
            c.alias.toLowerCase().includes(q) ||
            c.slug.includes(q)
          );
        })
        .slice(0, 8)
    : [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">模拟测试模式</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 13, color: '#94a3b8', lineHeight: 1.5 }}>
            无需打开英雄联盟客户端，即可模拟大乱斗选人 / 备选池 / 对局切换，方便调试手机排版与测试各个数据网站。
          </p>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="primary-btn"
              style={{ flex: 1 }}
              onClick={() => void onRandomSim()}
            >
              <Dices size={16} />
              随机一局海克斯选人 (含6个备选池)
            </button>
            {state.simulationActive && (
              <button type="button" className="danger-btn" onClick={() => void onStopSim()}>
                <PowerOff size={15} />
                退出模拟
              </button>
            )}
          </div>

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>自定义模拟状态</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <select
                className="field-select"
                value={selectedChampId}
                onChange={(e) => setSelectedChampId(Number(e.target.value))}
              >
                {champions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.zhName} ({c.alias})
                  </option>
                ))}
              </select>
              <select
                className="field-select"
                style={{ width: 130 }}
                value={phase}
                onChange={(e) => setPhase(e.target.value === 'InGame' ? 'InGame' : 'ChampSelect')}
              >
                <option value="ChampSelect">选人阶段</option>
                <option value="InGame">对局中</option>
              </select>
            </div>
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                void onUpdateSim({
                  enabled: true,
                  phase,
                  championId: selectedChampId,
                  benchChampionIds: phase === 'InGame' ? [] : state.benchChampionIds,
                })
              }
            >
              应用到所有已连接手机
            </button>
          </div>

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
              备选池英雄 ({state.benchChampionIds.length})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {state.benchChampionIds.map((id) => {
                const c = championMap.get(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className="mini-btn active"
                    onClick={() => void removeBenchHero(id)}
                    title="点击移出备选池"
                  >
                    {c?.zhName ?? id} ×
                  </button>
                );
              })}
              {state.benchChampionIds.length === 0 && (
                <span style={{ fontSize: 12, color: '#94a3b8' }}>当前无备选英雄</span>
              )}
            </div>

            <input
              className="field-input"
              placeholder="输入英雄名添加到备选池..."
              value={benchQuery}
              onChange={(e) => setBenchQuery(e.target.value)}
            />
            {matchingBenchCandidates.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {matchingBenchCandidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="mini-btn"
                    onClick={() => {
                      void addBenchHero(c.id);
                      setBenchQuery('');
                    }}
                  >
                    + {c.zhName}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="site-card">
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
              模拟海克斯弹窗切栏（测试自动识别效果）
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className={`mini-btn ${state.activeRarity === 'prismatic' ? 'active' : ''}`}
                onClick={() => void onSetRarity('prismatic', 'simulator')}
              >
                棱彩 (Alt+1)
              </button>
              <button
                type="button"
                className={`mini-btn ${state.activeRarity === 'gold' ? 'active' : ''}`}
                onClick={() => void onSetRarity('gold', 'simulator')}
              >
                金色 (Alt+2)
              </button>
              <button
                type="button"
                className={`mini-btn ${state.activeRarity === 'silver' ? 'active' : ''}`}
                onClick={() => void onSetRarity('silver', 'simulator')}
              >
                银色 (Alt+3)
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() => void onSetRarity(null, 'simulator')}
              >
                清除 (Alt+0)
              </button>
            </div>
            <div className="diag-item" style={{ padding: '8px 10px' }}>
              <span style={{ fontSize: 12 }}>
                电脑左上角出装悬浮窗 ({state.hotkeys?.toggleOverlay || '未绑定'})
              </span>
              <button
                type="button"
                className={`mini-btn ${state.overlayVisible ? 'active' : ''}`}
                onClick={() => void onToggleOverlay(!state.overlayVisible)}
              >
                {state.overlayVisible ? '已开启' : '已隐藏'}
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className="primary-btn"
                style={{ flex: 1, padding: '8px 12px', fontSize: 12 }}
                onClick={() => {
                  void onSimulateOcr();
                  onClose();
                }}
              >
                模拟识别海克斯三选一（测试推荐效果）
              </button>
            </div>

            <div className="diag-item" style={{ padding: '8px 10px' }}>
              <span style={{ fontSize: 12 }}>自动识别海克斯三选一（免快捷键）</span>
              <button
                type="button"
                className={`mini-btn ${state.autoOcrEnabled ? 'active' : ''}`}
                onClick={() => void onToggleAutoOcr(!state.autoOcrEnabled)}
              >
                {state.autoOcrEnabled ? '已开启' : '已关闭'}
              </button>
            </div>
            <div className="diag-item" style={{ padding: '8px 10px' }}>
              <span style={{ fontSize: 12 }}>中文 OCR 组件状态与修复命令</span>
              <button
                type="button"
                className="mini-btn"
                onClick={() => {
                  onClose();
                  onOpenOcrSetup();
                }}
              >
                {state.ocrStatus.ready ? '已就绪 · 查看详情' : '点击修复 / 教程'}
              </button>
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.5 }}>
              注：对局内双通道标题带自动识别海克斯（低开销不占游戏帧率）；已彻底移除与游戏镜头冲突的 F 区快捷键，默认使用 {state.hotkeys?.scanAugments || 'Alt+Q'} 手动识图、{state.hotkeys?.cycleBuild || 'Alt+E'} 切换流派、{state.hotkeys?.toggleOverlay || 'Alt+H'} 显隐悬浮窗（均可在 OCR 设置弹窗自定义）。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
