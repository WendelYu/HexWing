import {
  ArrowLeft,
  ArrowRight,
  Check,
  GripVertical,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AugmentRarity,
  CanvasLayouts,
  CanvasWidgetConfig,
  CanvasWidgetType,
  ChampionInfo,
  HeroModulesPayload,
  LiveState,
  RaritySource,
} from '../../../shared/types';
import { CanvasWidgetBody, WIDGET_CATALOG } from './CanvasWidgets';

interface CustomCanvasViewProps {
  champion: ChampionInfo;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  benchChampions: ChampionInfo[];
  layouts: CanvasLayouts;
  isLandscape: boolean;
  onRequestModules: (championId: number) => void;
  onSelectPreview: (id: number | null) => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
  onSaveLayouts: (next: CanvasLayouts) => Promise<void>;
  onResetLayouts: () => Promise<void>;
}

const PRESETS: Record<string, { label: string; layouts: CanvasLayouts }> = {
  dual: {
    label: '双站融合',
    layouts: {
      portrait: [
        { id: 'p-hero', type: 'hero-banner', colSpan: 12, heightPx: 112, scale: 1 },
        { id: 'p-aramhex-aug', type: 'aramhex-augments', colSpan: 12, heightPx: 380, scale: 1 },
        { id: 'p-cchappy-build', type: 'cchappy-build', colSpan: 12, heightPx: 230, scale: 1 },
        { id: 'p-cchappy-traps', type: 'cchappy-traps', colSpan: 12, heightPx: 180, scale: 1 },
      ],
      landscape: [
        { id: 'l-aramhex-aug', type: 'aramhex-augments', colSpan: 7, heightPx: 310, scale: 0.95 },
        { id: 'l-cchappy-build', type: 'cchappy-build', colSpan: 5, heightPx: 170, scale: 0.9 },
        {
          id: 'l-cchappy-prism',
          type: 'cchappy-augments-prismatic',
          colSpan: 5,
          heightPx: 170,
          scale: 0.9,
        },
        { id: 'l-cchappy-traps', type: 'cchappy-traps', colSpan: 7, heightPx: 150, scale: 0.9 },
      ],
    },
  },
  hexFocus: {
    label: '海克斯专精',
    layouts: {
      portrait: [
        { id: 'p-aramhex-aug', type: 'aramhex-augments', colSpan: 12, heightPx: 410, scale: 1 },
        { id: 'p-cchappy-prism', type: 'cchappy-augments-prismatic', colSpan: 6, heightPx: 210, scale: 0.95 },
        { id: 'p-cchappy-gold', type: 'cchappy-augments-gold', colSpan: 6, heightPx: 210, scale: 0.95 },
        { id: 'p-cchappy-traps', type: 'cchappy-traps', colSpan: 12, heightPx: 160, scale: 0.95 },
      ],
      landscape: [
        { id: 'l-aramhex-aug', type: 'aramhex-augments', colSpan: 6, heightPx: 320, scale: 0.95 },
        { id: 'l-cchappy-prism', type: 'cchappy-augments-prismatic', colSpan: 6, heightPx: 160, scale: 0.9 },
        { id: 'l-cchappy-gold', type: 'cchappy-augments-gold', colSpan: 6, heightPx: 160, scale: 0.9 },
        { id: 'l-cchappy-traps', type: 'cchappy-traps', colSpan: 12, heightPx: 140, scale: 0.9 },
      ],
    },
  },
};

export function CustomCanvasView({
  champion,
  modules,
  state,
  benchChampions,
  layouts,
  isLandscape,
  onRequestModules,
  onSelectPreview,
  onSetRarity,
  onSaveLayouts,
  onResetLayouts,
}: CustomCanvasViewProps) {
  const [editMode, setEditMode] = useState(false);
  const [editingTarget, setEditingTarget] = useState<'portrait' | 'landscape'>(
    isLandscape ? 'landscape' : 'portrait',
  );
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [draftList, setDraftList] = useState<CanvasWidgetConfig[] | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRequestModules(champion.id);
  }, [champion.id, onRequestModules]);

  useEffect(() => {
    if (!editMode) {
      setEditingTarget(isLandscape ? 'landscape' : 'portrait');
    }
  }, [editMode, isLandscape]);

  const activeTarget: 'portrait' | 'landscape' = editMode
    ? editingTarget
    : isLandscape
      ? 'landscape'
      : 'portrait';

  const currentWidgets = draftList ?? layouts[activeTarget];

  const catalogMap = useMemo(() => {
    const map = new Map(WIDGET_CATALOG.map((w) => [w.type, w]));
    return map;
  }, []);

  const commitList = (nextList: CanvasWidgetConfig[]) => {
    const nextLayouts: CanvasLayouts = {
      ...layouts,
      [activeTarget]: nextList,
    };
    void onSaveLayouts(nextLayouts);
  };

  const updateWidget = (id: string, patch: Partial<CanvasWidgetConfig>) => {
    const nextList = currentWidgets.map((w) => (w.id === id ? { ...w, ...patch } : w));
    commitList(nextList);
  };

  const moveWidget = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= currentWidgets.length) return;
    const copy = [...currentWidgets];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    commitList(copy);
  };

  const removeWidget = (id: string) => {
    if (currentWidgets.length <= 1) return;
    commitList(currentWidgets.filter((w) => w.id !== id));
  };

  const addWidget = (type: CanvasWidgetType) => {
    const meta = catalogMap.get(type);
    const next: CanvasWidgetConfig = {
      id: `${activeTarget[0]}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      type,
      colSpan: meta?.defaultColSpan ?? 12,
      heightPx: meta?.defaultHeightPx ?? 220,
      scale: isLandscape ? 0.92 : 1,
    };
    commitList([...currentWidgets, next]);
    setShowAddPicker(false);
  };

  const startResize = (widget: CanvasWidgetConfig, startEvent: React.PointerEvent) => {
    startEvent.preventDefault();
    startEvent.stopPropagation();
    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    const gridWidth = gridRef.current?.clientWidth || 360;
    const colPx = gridWidth / 12;
    const initialSpan = widget.colSpan;
    const initialHeight = widget.heightPx;

    let latestList = currentWidgets;
    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const spanDelta = Math.round(dx / Math.max(colPx, 20));
      const nextSpan = Math.min(12, Math.max(3, initialSpan + spanDelta));
      const nextHeight = Math.min(800, Math.max(110, Math.round(initialHeight + dy)));
      latestList = currentWidgets.map((w) =>
        w.id === widget.id ? { ...w, colSpan: nextSpan, heightPx: nextHeight } : w,
      );
      setDraftList(latestList);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDraftList(null);
      commitList(latestList);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="canvas-shell">
      <div className="canvas-toolbar">
        <div className="canvas-toolbar-left">
          <button
            type="button"
            className={`mini-btn ${editMode ? 'active' : ''}`}
            onClick={() => setEditMode((v) => !v)}
          >
            {editMode ? <Check size={12} /> : <Pencil size={12} />}
            {editMode ? '完成编辑并同步' : '编辑画布 (自由拼装/缩放)'}
          </button>

          {editMode && (
            <button
              type="button"
              className="mini-btn active"
              onClick={() =>
                setEditingTarget((t) => (t === 'portrait' ? 'landscape' : 'portrait'))
              }
            >
              正在编辑：{editingTarget === 'portrait' ? '竖屏布局' : '横屏布局'} (点此切换)
            </button>
          )}
        </div>

        <div className="canvas-toolbar-right">
          {editMode && (
            <>
              <button
                type="button"
                className="mini-btn active"
                onClick={() => setShowAddPicker(true)}
              >
                <Plus size={12} />
                添加模块
              </button>
              {Object.entries(PRESETS).map(([key, preset]) => (
                <button
                  key={key}
                  type="button"
                  className="mini-btn"
                  onClick={() => void onSaveLayouts(preset.layouts)}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                className="mini-btn"
                onClick={() => void onResetLayouts()}
                title="恢复默认布局"
              >
                <RotateCcw size={12} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="canvas-scroll-area">
        <div className="canvas-grid" ref={gridRef}>
          {currentWidgets.map((widget, idx) => {
            const meta = catalogMap.get(widget.type);
            const scalePct = Math.round(widget.scale * 100);
            return (
              <div
                key={widget.id}
                className={`canvas-widget ${editMode ? 'editing' : ''}`}
                style={
                  {
                    gridColumn: `span ${widget.colSpan} / span ${widget.colSpan}`,
                    height: editMode ? `${widget.heightPx + 34}px` : `${widget.heightPx}px`,
                    '--widget-scale': String(widget.scale),
                  } as React.CSSProperties
                }
                draggable={editMode}
                onDragStart={() => setDragId(widget.id)}
                onDragOver={(e) => {
                  if (editMode) e.preventDefault();
                }}
                onDrop={() => {
                  if (!editMode || !dragId || dragId === widget.id) return;
                  const fromIdx = currentWidgets.findIndex((w) => w.id === dragId);
                  const toIdx = idx;
                  if (fromIdx === -1) return;
                  const copy = [...currentWidgets];
                  const [moved] = copy.splice(fromIdx, 1);
                  copy.splice(toIdx, 0, moved);
                  setDragId(null);
                  commitList(copy);
                }}
              >
                <div className="canvas-widget-head">
                  <div className="canvas-widget-title">
                    {editMode && <GripVertical size={13} style={{ cursor: 'grab', opacity: 0.7 }} />}
                    <span className={`cw-source-tag ${meta?.sourceTag === 'CCHappy' ? 'cc' : meta?.sourceTag === 'AramHex' ? 'ah' : 'gen'}`}>
                      {meta?.sourceTag ?? '模块'}
                    </span>
                    <span>{meta?.label ?? widget.type}</span>
                  </div>

                  {editMode && (
                    <div className="canvas-widget-actions">
                      <button
                        type="button"
                        className="cw-tool-btn"
                        disabled={idx === 0}
                        onClick={() => moveWidget(idx, -1)}
                        title="前移"
                      >
                        <ArrowLeft size={11} />
                      </button>
                      <button
                        type="button"
                        className="cw-tool-btn"
                        disabled={idx === currentWidgets.length - 1}
                        onClick={() => moveWidget(idx, 1)}
                        title="后移"
                      >
                        <ArrowRight size={11} />
                      </button>
                      <button
                        type="button"
                        className="cw-tool-btn"
                        onClick={() =>
                          updateWidget(widget.id, {
                            scale: Math.max(0.7, Math.round((widget.scale - 0.1) * 10) / 10),
                          })
                        }
                        title="缩小内容"
                      >
                        <ZoomOut size={11} />
                      </button>
                      <span className="cw-scale-label">{scalePct}%</span>
                      <button
                        type="button"
                        className="cw-tool-btn"
                        onClick={() =>
                          updateWidget(widget.id, {
                            scale: Math.min(1.4, Math.round((widget.scale + 0.1) * 10) / 10),
                          })
                        }
                        title="放大内容"
                      >
                        <ZoomIn size={11} />
                      </button>
                      {currentWidgets.length > 1 && (
                        <button
                          type="button"
                          className="cw-tool-btn danger"
                          onClick={() => removeWidget(widget.id)}
                          title="移除模块"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {editMode && (
                  <div className="canvas-widget-sizebar">
                    <span>宽度:</span>
                    {[
                      { label: '1/3', span: 4 },
                      { label: '1/2', span: 6 },
                      { label: '2/3', span: 8 },
                      { label: '全宽', span: 12 },
                    ].map((opt) => (
                      <button
                        key={opt.span}
                        type="button"
                        className={`mini-btn ${widget.colSpan === opt.span ? 'active' : ''}`}
                        style={{ padding: '1px 6px', fontSize: 10 }}
                        onClick={() => updateWidget(widget.id, { colSpan: opt.span })}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <span style={{ marginLeft: 4 }}>高度: {widget.heightPx}px</span>
                    <button
                      type="button"
                      className="mini-btn"
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() =>
                        updateWidget(widget.id, { heightPx: Math.max(110, widget.heightPx - 40) })
                      }
                    >
                      矮
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      style={{ padding: '1px 6px', fontSize: 10 }}
                      onClick={() =>
                        updateWidget(widget.id, { heightPx: Math.min(800, widget.heightPx + 40) })
                      }
                    >
                      高
                    </button>
                  </div>
                )}

                <div className="canvas-widget-body">
                  <CanvasWidgetBody
                    type={widget.type}
                    champion={champion}
                    modules={modules}
                    state={state}
                    benchChampions={benchChampions}
                    onSelectPreview={onSelectPreview}
                    onSetRarity={onSetRarity}
                  />
                </div>

                {editMode && (
                  <div
                    className="canvas-resize-handle"
                    onPointerDown={(e) => startResize(widget, e)}
                    title="拖拽调整宽度与高度"
                  >
                    <Maximize2 size={11} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {showAddPicker && (
        <div className="modal-backdrop" onClick={() => setShowAddPicker(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">
                添加模块到{activeTarget === 'portrait' ? '竖屏' : '横屏'}画布
              </h3>
              <button type="button" className="icon-btn" onClick={() => setShowAddPicker(false)}>
                <X size={17} />
              </button>
            </div>

            <div className="modal-body">
              {(['CCHappy', 'AramHex', '通用'] as const).map((group) => (
                <div key={group} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#c8aa6e' }}>
                    {group} 数据模块
                  </div>
                  {WIDGET_CATALOG.filter((w) => w.sourceTag === group).map((entry) => (
                    <button
                      key={entry.type}
                      type="button"
                      className="site-card"
                      style={{ cursor: 'pointer', textAlign: 'left' }}
                      onClick={() => addWidget(entry.type)}
                    >
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                        + {entry.label}
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{entry.description}</div>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
