import {
  HelpCircle,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Info,
  ArrowRight,
  Square,
  FolderTree,
  Table2,
  Percent,
} from 'lucide-react';
import type { LoggerEntry } from '../state/types';

export function getIconForType(type: LoggerEntry['type']): { icon: typeof HelpCircle; className: string } {
  switch (type) {
    case 'loading': return { icon: Loader2, className: 'text-primary animate-spin' };
    case 'success': return { icon: CheckCircle2, className: 'text-green-500' };
    case 'error': return { icon: XCircle, className: 'text-destructive' };
    case 'warning': return { icon: AlertTriangle, className: 'text-amber-500' };
    case 'info': return { icon: Info, className: 'text-muted-foreground' };
    case 'log': return { icon: ArrowRight, className: 'text-foreground' };
    case 'tree': return { icon: FolderTree, className: 'text-primary' };
    case 'table': return { icon: Table2, className: 'text-primary' };
    case 'progressbar': return { icon: Percent, className: 'text-primary' };
    case 'forceStop': return { icon: Square, className: 'text-muted-foreground' };
    default: return { icon: Info, className: 'text-muted-foreground' };
  }
}
