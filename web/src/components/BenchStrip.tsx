import { ArrowUpDown, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChampionInfo } from '../../../shared/types';

interface BenchStripProps {
  currentChampionId: number | null;
  benchChampionIds: number[];
  previewChampionId: number | null;
  championMap: Map<number, ChampionInfo>;
  onSelectPreview: (id: number | null) => void;
}

export function BenchStrip({
  currentChampionId,
  benchChampionIds,
  previewChampionId,
  championMap,
  onSelectPreview,
}: BenchStripProps) {
  const [sortByWinRate, setSortByWinRate] = useState(true);

  const items = useMemo(() => {
    const uniqueIds: number[] = [];
    const seen = new Set<number>();
    if (currentChampionId) {
      seen.add(currentChampionId);
      uniqueIds.push(currentChampionId);
    }
    for (const id of benchChampionIds) {
      if (!seen.has(id)) {
        seen.add(id);
        uniqueIds.push(id);
      }
    }

    const list = uniqueIds
      .map((id) => championMap.get(id))
      .filter((c): c is ChampionInfo => Boolean(c));

    if (sortByWinRate) {
      list.sort((a, b) => (b.winRate ?? -1) - (a.winRate ?? -1));
    }
    return list;
  }, [benchChampionIds, championMap, currentChampionId, sortByWinRate]);

  if (benchChampionIds.length === 0 || items.length === 0) {
    return null;
  }

  const effectiveId = previewChampionId ?? currentChampionId;

  return (
    <section className="bench-strip">
      <div className="bench-header">
        <span>选人备选池（点头像可预查数据）</span>
        <div className="bench-controls">
          {previewChampionId !== null && previewChampionId !== currentChampionId && (
            <button
              type="button"
              className="mini-btn active"
              onClick={() => onSelectPreview(null)}
            >
              <RotateCcw size={11} />
              返回当前英雄
            </button>
          )}
          <button
            type="button"
            className={`mini-btn ${sortByWinRate ? 'active' : ''}`}
            onClick={() => setSortByWinRate((v) => !v)}
          >
            <ArrowUpDown size={11} />
            按胜率排序
          </button>
        </div>
      </div>

      <div className="bench-scroll">
        {items.map((champ) => {
          const isCurrent = champ.id === currentChampionId;
          const isActive = champ.id === effectiveId;
          const wr = champ.winRate;
          const wrClass =
            wr === undefined ? 'low' : wr >= 0.53 ? 'high' : wr >= 0.5 ? 'mid' : 'low';

          return (
            <button
              key={champ.id}
              type="button"
              className={`bench-card ${isActive ? 'active' : ''} ${isCurrent ? 'current' : ''}`}
              onClick={() => onSelectPreview(champ.id === currentChampionId ? null : champ.id)}
            >
              <img src={champ.iconUrl} alt={champ.zhName} />
              <span className="bench-card-name">{champ.zhName}</span>
              <span className={`bench-wr ${wrClass}`}>
                {wr !== undefined ? `${(wr * 100).toFixed(1)}%` : isCurrent ? '当前' : '备选'}
                {typeof champ.rank === 'number' && champ.rank > 0 ? ` #${champ.rank}` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
