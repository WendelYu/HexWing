import { ArrowUpDown, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChampionInfo } from '../../../shared/types';

interface ChampionPickerModalProps {
  champions: ChampionInfo[];
  onClose: () => void;
  onSelectChampion: (id: number) => void;
}

export function ChampionPickerModal({
  champions,
  onClose,
  onSelectChampion,
}: ChampionPickerModalProps) {
  const [query, setQuery] = useState('');
  const [sortByWinRate, setSortByWinRate] = useState(true);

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
          <h3 className="modal-title">快速搜索英雄攻略 (Ctrl+K)</h3>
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
                placeholder="输入中文名、称号或英文别名，按 Enter 直达首选英雄"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filtered[0]) {
                    e.preventDefault();
                    onSelectChampion(filtered[0].id);
                    onClose();
                  }
                }}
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
              按胜率排
            </button>
          </div>

          <div className="champ-grid">
            {filtered.map((c) => (
              <button
                key={c.id}
                type="button"
                className="champ-row-btn"
                onClick={() => {
                  onSelectChampion(c.id);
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
