import { useEffect, useRef } from 'react';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  suffix?: string;
  durationMs?: number;
  locale?: boolean;
}

export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = '',
  durationMs = 360,
  locale = false,
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const prevRef = useRef(value);

  const formatVal = (v: number): string => {
    const safe = Number.isFinite(v) ? v : 0;
    const body =
      decimals > 0
        ? safe.toFixed(decimals)
        : locale
          ? Math.round(safe).toLocaleString()
          : String(Math.round(safe));
    return `${body}${suffix}`;
  };

  useEffect(() => {
    const el = spanRef.current;
    const from = prevRef.current;
    const to = value;
    prevRef.current = to;
    if (!el) return;

    if (!Number.isFinite(to)) {
      el.textContent = formatVal(0);
      return;
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || Math.abs(to - from) < 0.001) {
      el.textContent = formatVal(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      if (spanRef.current) {
        spanRef.current.textContent = formatVal(from + (to - from) * eased);
      }
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  });

  return <span ref={spanRef}>{formatVal(value)}</span>;
}
