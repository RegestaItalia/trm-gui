import { useState, useEffect, useCallback, useRef } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Info, ArrowRight, Loader2, X, type LucideIcon } from 'lucide-react';
import type { LoggerEntryType } from '../state/types';
import type { LoggerEntry } from '../state/types';
import { AnsiText } from './AnsiText';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

interface Toast {
  id: string;
  type: LoggerEntryType;
  text?: string;
  timestamp: number;
}

interface ActivityRibbonProps {
  entries: LoggerEntry[];
  onConsume: (ids: string[]) => void;
}

const ICONS: Record<string, LucideIcon> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
  log: ArrowRight,
  loading: Loader2,
};

const ICON_COLORS: Record<string, string> = {
  success: 'text-green-600 dark:text-green-400',
  error: 'text-destructive',
  warning: 'text-amber-600 dark:text-amber-400',
  info: 'text-primary',
  log: 'text-muted-foreground',
  loading: 'text-muted-foreground',
};

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }): JSX.Element {
  const [closing, setClosing] = useState(false);

  const dismiss = useCallback(() => {
    setClosing(true);
    window.setTimeout(() => onDismiss(toast.id), 160);
  }, [onDismiss, toast.id]);

  useEffect(() => {
    const timer = setTimeout(dismiss, 4000);
    return () => clearTimeout(timer);
  }, [dismiss]);

  const Icon = ICONS[toast.type] || Info;

  return (
    <div className={cn(
      'toast-message flex max-w-full items-start gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3 shadow-lg shadow-black/10',
      closing ? 'toast-message-out' : 'toast-message-in'
    )}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', ICON_COLORS[toast.type] || 'text-muted-foreground', toast.type === 'loading' && 'animate-spin')} />
      <span className="min-w-0 flex-1 whitespace-normal break-all text-sm leading-5"><AnsiText text={toast.text} /></span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="-mr-1 text-muted-foreground hover:text-foreground"
        onClick={dismiss}
        aria-label="Dismiss notification"
        title="Dismiss"
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}

export function ActivityRibbon({ entries, onConsume }: ActivityRibbonProps): JSX.Element {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seenToastIdsRef = useRef(new Set<string>());

  useEffect(() => {
    if (entries.length === 0) return;
    const nextToasts = entries.filter(entry => {
      if (entry.debug || entry.type === 'loading' || entry.type === 'progressbar' || entry.type === 'forceStop') return false;
      if (!entry.text) return false;
      if (seenToastIdsRef.current.has(entry.id)) return false;
      return true;
    });
    if (nextToasts.length === 0) return;

    nextToasts.forEach(entry => seenToastIdsRef.current.add(entry.id));
    onConsume(nextToasts.map(entry => entry.id));
    const mappedToasts = nextToasts.map(entry => ({
      id: entry.id,
      type: entry.type,
      text: entry.text,
      timestamp: entry.timestamp,
    }));

    setToasts(prev => [
      ...prev,
      ...mappedToasts,
    ].slice(-5));
  }, [entries, onConsume]);

  const handleDismiss = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  if (toasts.length === 0) return <></>;

  return (
    <div className="activity-ribbon fixed right-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-1">
      {toasts.map(t => (
        <ToastItem key={t.id} toast={t} onDismiss={handleDismiss} />
      ))}
    </div>
  );
}
