import { ArrowUpDown, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChampionInfo } from '../../../shared/types';

interface ChampionPickerModalProps {
  champions: ChampionInfo[];
  onClose: () => void;
  onPreviewLocal: (id: number) => void;
  onSyncAllSimulated: (id: number) => void;
}

export function ChampionPickerModal({
  champions,
  onClose,
  onPreviewLocal,
  onSyncAllSimulated,
}: ChampionPickerModalProps) {
  const [query, setQuery] = useState('');
  const [sortByWinRate, setSortByWinRate] = useState(true);
  const [actionMode, setActionMode] = useState<'preview' | 'simulate'>('preview');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? champions.filter(
          (c) =>
            c.zhName.toLowerCase().includes(q) ||
            c.zhTitle.toLowerCase().includes(q) ||
            c.alias.toLowerCase().includes(q) ||
            c.slug.includes(q) ||
            String(c.id) === q,
        )
      : [...champions];

    if (sortByWinRate) {
      list.sort((a, b) => (b.winRate ?? -1) - (a.winRate ?? -1));
    }
    return list.slice(0, 60);
  }, [champions, query, sortByWinRate]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">搜索 / 选择英雄</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: 11, color: '#94a3b8' }}
              />
              <input
                className="field-input"
                style={{ paddingLeft: 32 }}
                placeholder="输入中文名、称号、英文名或 ID（如 斯莫德 / Smolder）"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
            </div>
            <button
              type="button"
              className={`mini-btn ${sortByWinRate ? 'active' : ''}`}
              style={{ height: 36, padding: '0 10px' }}
              onClick={() => setSortByWinRate((v) => !v)}
            >
              <ArrowUpDown size={13} />
              胜率榜
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`mini-btn ${actionMode === 'preview' ? 'active' : ''}`}
              onClick={() => setActionMode('preview')}
            >
              仅本机预览
            </button>
            <button
              type="button"
              className={`mini-btn ${actionMode === 'simulate' ? 'active' : ''}`}
              onClick={() => setActionMode('simulate')}
            >
              设为当前英雄并同步所有端（模拟）
            </button>
          </div>

          <div className="champ-grid">
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                className="champ-row-btn"
                onClick={() => {
                  if (actionMode === 'simulate') {
                    onSyncAllSimulated(c.id);
                  } else {
                    onPreviewLocal(c.id);
                  }
                  onClose();
                }}
              >
                <img src={c.iconUrl} alt={c.zhName} />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {c.zhName}
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    {c.winRate !== undefined ? `${(c.winRate * 100).toFixed(1)}% · #${c.rank ?? '-'}` : c.alias}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
