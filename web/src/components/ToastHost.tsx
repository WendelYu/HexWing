import { CheckCircle2, Info, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';

export type ToastTone = 'success' | 'info' | 'gold';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

type Listener = (toast: ToastItem) => void;

const listeners = new Set<Listener>();
let seq = 1;

export function emitToast(message: string, tone: ToastTone = 'info'): void {
  const item: ToastItem = { id: seq++, message, tone };
  for (const fn of listeners) {
    fn(item);
  }
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast: Listener = (toast) => {
      setItems((prev) => [...prev.slice(-2), toast]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== toast.id));
      }, 2800);
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="hw-toast-stack" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`hw-toast tone-${t.tone}`}>
          {t.tone === 'success' ? (
            <CheckCircle2 size={14} />
          ) : t.tone === 'gold' ? (
            <Sparkles size={14} />
          ) : (
            <Info size={14} />
          )}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
