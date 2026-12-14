import { Coins } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { RichItemMeta } from '../../../shared/types';

export interface DisplayItemInfo {
  id: string | number;
  name: string;
  iconUrl: string;
  price?: number;
  description?: string;
  tip?: string;
  winRate?: number;
  pickRate?: number;
  games?: number;
  tag?: string;
}

interface ItemChipWithTooltipProps {
  item: DisplayItemInfo;
  meta?: RichItemMeta;
  orderBadge?: string;
  variant?: 'core' | 'followup' | 'boot' | 'starter' | 'optional' | 'compact';
  className?: string;
}

function splitStatsAndBody(
  description?: string,
  meta?: RichItemMeta,
): { statsLine?: string; bodyLines: string[] } {
  if (meta?.statsText) {
    const body = (meta.description || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    return { statsLine: meta.statsText, bodyLines: body };
  }
  if (!description) return { bodyLines: [] };
  const lines = description
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (lines.length === 0) return { bodyLines: [] };
  const statsParts: string[] = [];
  const bodyLines: string[] = [];
  for (const line of lines) {
    if (bodyLines.length === 0 && /^[+\d]/.test(line) && line.length <= 24) {
      statsParts.push(line);
    } else {
      bodyLines.push(line);
    }
  }
  return {
    statsLine: statsParts.length > 0 ? statsParts.join(' · ') : undefined,
    bodyLines: bodyLines.slice(0, 4),
  };
}

export function ItemChipWithTooltip({
  item,
  meta,
  orderBadge,
  variant = 'core',
  className = '',
}: ItemChipWithTooltipProps) {
  const [anchor, setAnchor] = useState<{ x: number; y: number; above: boolean } | null>(null);

  const price = item.price ?? meta?.price;
  const { statsLine, bodyLines } = splitStatsAndBody(item.description, meta);

  const handleEnter = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const tooltipW = 290;
    const rawX = rect.left + rect.width / 2;
    const clampedX = Math.max(
      tooltipW / 2 + 12,
      Math.min(window.innerWidth - tooltipW / 2 - 12, rawX),
    );
    const above = rect.top > 220;
    const y = above ? rect.top - 10 : rect.bottom + 10;
    setAnchor({ x: clampedX, y, above });
  };

  const tooltipNode =
    anchor && typeof document !== 'undefined'
      ? createPortal(
          <div
            className={`hx-item-tooltip ${anchor.above ? 'pos-above' : 'pos-below'}`}
            style={{ left: anchor.x, top: anchor.y }}
            role="tooltip"
          >
            <div className="hx-tip-head">
              <img src={item.iconUrl} alt={item.name} className="hx-tip-icon" />
              <div className="hx-tip-title-col">
                <div className="hx-tip-name-row">
                  <strong>{item.name}</strong>
                  {item.tag && <span className="hx-tip-tag">{item.tag}</span>}
                </div>
                <div className="hx-tip-sub-row">
                  {typeof price === 'number' && price > 0 && (
                    <span className="hx-tip-gold">
                      <Coins size={11} />
                      {price}
                    </span>
                  )}
                  {typeof item.winRate === 'number' && (
                    <span className={`hx-tip-wr ${item.winRate >= 0.5 ? 'pos' : ''}`}>
                      胜率 {(item.winRate * 100).toFixed(1)}%
                    </span>
                  )}
                  {typeof item.pickRate === 'number' && item.pickRate > 0 && (
                    <span className="hx-tip-pick">
                      选用 {(item.pickRate * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
            </div>
            {statsLine && <div className="hx-tip-stats">{statsLine}</div>}
            {item.tip && <div className="hx-tip-callout">💡 {item.tip}</div>}
            {bodyLines.length > 0 && (
              <div className="hx-tip-desc">
                {bodyLines.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  if (variant === 'compact') {
    return (
      <>
        <span
          className={`hx-compact-item ${className}`}
          onMouseEnter={(e) => handleEnter(e.currentTarget)}
          onMouseLeave={() => setAnchor(null)}
        >
          <img src={item.iconUrl} alt={item.name} loading="lazy" />
        </span>
        {tooltipNode}
      </>
    );
  }

  return (
    <>
      <div
        className={`hx-item-chip v-${variant} ${className}`}
        onMouseEnter={(e) => handleEnter(e.currentTarget)}
        onMouseLeave={() => setAnchor(null)}
      >
        <div className="hx-item-icon-wrap">
          <img src={item.iconUrl} alt={item.name} className="hx-item-icon" loading="lazy" />
          {orderBadge && <span className="hx-item-order-badge">{orderBadge}</span>}
        </div>
        <div className="hx-item-text">
          <span className="hx-item-name">{item.name}</span>
          <div className="hx-item-sub">
            {item.tag && <span className="hx-item-tag-pill">{item.tag}</span>}
            {typeof item.winRate === 'number' ? (
              <span className={`hx-item-wr ${item.winRate >= 0.52 ? 'top' : item.winRate >= 0.5 ? 'pos' : ''}`}>
                {(item.winRate * 100).toFixed(1)}%
              </span>
            ) : typeof price === 'number' && price > 0 ? (
              <span className="hx-item-gold">{price}g</span>
            ) : null}
          </div>
        </div>
      </div>
      {tooltipNode}
    </>
  );
}
