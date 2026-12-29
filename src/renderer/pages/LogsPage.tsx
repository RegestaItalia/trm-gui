import { useEffect, useState, useMemo } from 'react';
import { useLogger } from '../state/LoggerContext';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AnsiText, stripAnsi } from '../components/AnsiText';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Hourglass,
  Info,
  ArrowRight,
  Trash2,
  Bug,
  ChevronDown,
  ChevronRight,
  Ban,
  Save,
  Check,
  Copy,
  FolderTree,
  Table2,
  Percent,
} from 'lucide-react';
import type { LoggerEntry, LogSession } from '../state/types';
import type { CommandMetadata } from '../../shared/ipc-types';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

const ICON_MAP: Record<string, typeof CheckCircle2> = {
  loading: Hourglass,
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
  log: ArrowRight,
  tree: FolderTree,
  table: Table2,
  progressbar: Percent,
};

const COLOR_MAP: Record<string, string> = {
  loading: 'text-primary',
  success: 'text-green-500',
  error: 'text-destructive',
  warning: 'text-amber-500',
  info: 'text-muted-foreground',
  log: 'text-foreground',
  tree: 'text-primary',
  table: 'text-primary',
  progressbar: 'text-primary',
};

const STATUS_ICON: Record<string, typeof CheckCircle2> = {
  completed: CheckCircle2,
  error: XCircle,
  cancelled: Ban,
  running: Loader2,
};

const STATUS_COLOR: Record<string, string> = {
  completed: 'text-green-500',
  error: 'text-destructive',
  cancelled: 'text-muted-foreground',
  running: 'text-primary',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'Completed',
  error: 'Error',
  cancelled: 'Cancelled',
  running: 'Running',
};

function formatCompactJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getEntryText(entry: LoggerEntry): string {
  if (entry.type === 'tree') return `Tree ${formatCompactJson(entry.treeData)}`;
  if (entry.type === 'table') return `Table ${formatCompactJson({ header: entry.header || [], data: entry.data || [] })}`;
  if (entry.type === 'progressbar') {
    const current = entry.progress?.current ?? 0;
    const total = entry.progress?.total;
    const label = (entry.progress?.format || 'Progress').split(/[\[\{\(]/, 1)[0]?.trim() || 'Progress';
    const state = entry.progress?.action === 'stop' ? 'stopped' : entry.progress?.action || 'started';
    return typeof total === 'number' && total > 0
      ? `${label} ${current}/${total} ${state}`
      : `${label} ${state}`;
  }
  return entry.text || '';
}

function LogRow({ entry }: { entry: LoggerEntry }): JSX.Element {
  const Icon = ICON_MAP[entry.type] || Info;
  const color = COLOR_MAP[entry.type] || 'text-muted-foreground';
  const time = new Date(entry.timestamp).toLocaleTimeString();
  const entryText = getEntryText(entry);

  return (
    <div className={`flex items-start gap-2 py-1 text-sm ${entry.debug ? 'opacity-40' : ''}`}>
      <span className="shrink-0 w-14 text-xs text-muted-foreground font-mono">{time}</span>
      {entry.debug && <Bug size={12} className="shrink-0 mt-0.5 text-muted-foreground" />}
      <Icon size={12} className={`shrink-0 mt-0.5 ${color}`} />
      <span className={`${entry.debug ? 'text-muted-foreground italic' : 'text-foreground'}`}>
        <AnsiText text={entryText} />
      </span>
    </div>
  );
}

function SessionGroup({ session, entries, title, defaultOpen, onSave }: { session: LogSession; entries: LoggerEntry[]; title: string; defaultOpen: boolean; onSave: (sessionId: string) => void }): JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);
  const StatusIcon = STATUS_ICON[session.status] || Info;
  const statusColor = STATUS_COLOR[session.status] || 'text-muted-foreground';
  const time = new Date(session.startTime).toLocaleString();
  const count = entries.length;

  async function copyLogPath(): Promise<void> {
    if (!session.logFilePath) return;
    await navigator.clipboard.writeText(session.logFilePath);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex w-full items-center gap-3 px-3 py-2.5 hover:bg-accent/50 transition-colors">
        <button
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Collapse log' : 'Expand log'}
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <StatusIcon size={14} className={`shrink-0 ${statusColor} ${session.status === 'running' ? 'animate-spin' : ''}`} />
        <span className="flex-1 text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{time}</span>
        <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${statusColor.replace('text-', 'bg-').replace('500', '100')} ${statusColor}`}>
          {STATUS_LABEL[session.status] || session.status}
        </span>
        <span className="text-xs text-muted-foreground">{count} entries</span>
        {!session.saved && session.logSessionId ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-xs"
                className="border-primary/40 text-primary shadow-sm hover:border-primary hover:bg-primary/10 hover:text-primary hover:shadow-md"
                onClick={() => onSave(session.id)}
                aria-label="Save log"
              >
                <Save size={13} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Keep log file</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {session.saved && session.logFilePath && (
        <div className="flex items-center gap-2 border-t bg-muted/25 px-3 py-2">
          <span className="min-w-0 flex-1 select-text break-all font-mono text-[11px] text-muted-foreground">
            {session.logFilePath}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-xs"
                className="border-primary/40 text-primary shadow-sm hover:border-primary hover:bg-primary/10 hover:text-primary hover:shadow-md"
                onClick={copyLogPath}
                aria-label="Copy log path"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{copied ? 'Copied' : 'Copy path'}</TooltipContent>
          </Tooltip>
        </div>
      )}
      {open && (
        <div className="border-t px-3 py-2">
          {entries.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2 text-center">No entries</p>
          ) : (
            entries.map(e => <LogRow key={e.id} entry={e} />)
          )}
        </div>
      )}
    </div>
  );
}

export function LogsPage(): JSX.Element {
  const { sessions, allEntries, clearHistory, markSessionSaved } = useLogger();
  const [commands, setCommands] = useState<CommandMetadata[]>([]);
  const [filter, setFilter] = useState<'all' | 'debug' | 'success' | 'warning' | 'error'>('all');
  const [search, setSearch] = useState('');
  const [expandedAll, setExpandedAll] = useState(false);

  useEffect(() => {
    void window.electronAPI.getCommandMetadata().then(setCommands);
  }, []);

  const commandTitleById = useMemo(() => {
    return new Map(commands.map(command => [command.id, command.title]));
  }, [commands]);

  function getSessionTitle(session: LogSession): string {
    return commandTitleById.get(session.action) || session.action;
  }

  const entriesBySession = useMemo(() => {
    const map = new Map<string, LoggerEntry[]>();
    for (const s of sessions) {
      map.set(s.id, []);
    }
    for (const e of allEntries) {
      if (e.sessionId) {
        const arr = map.get(e.sessionId);
        if (arr) arr.push(e);
      }
    }
    return map;
  }, [sessions, allEntries]);

  const filteredSessions = useMemo(() => {
    return [...sessions].reverse().filter(s => {
      const entries = entriesBySession.get(s.id) || [];
      const matching = entries.filter(e => {
        if (filter === 'debug' && !e.debug) return false;
        if (filter === 'success' && e.type !== 'success') return false;
        if (filter === 'warning' && e.type !== 'warning') return false;
        if (filter === 'error' && e.type !== 'error') return false;
        return true;
      });
      if (search.trim()) {
        const q = search.toLowerCase();
        return matching.some(e => stripAnsi(getEntryText(e)).toLowerCase().includes(q));
      }
      return matching.length > 0;
    });
  }, [sessions, search, filter, entriesBySession]);

  function getFilteredEntries(sessionId: string): LoggerEntry[] {
    const entries = entriesBySession.get(sessionId) || [];
    return entries.filter(e => {
      if (filter === 'debug' && !e.debug) return false;
      if (filter === 'success' && e.type !== 'success') return false;
      if (filter === 'warning' && e.type !== 'warning') return false;
      if (filter === 'error' && e.type !== 'error') return false;
      return true;
    });
  }

  async function handleSave(sessionId: string): Promise<void> {
    await markSessionSaved(sessionId);
  }

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Logs</h2>
          <p className="text-sm text-muted-foreground">{sessions.length} action{sessions.length !== 1 ? 's' : ''} logged</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setExpandedAll(!expandedAll)}>
            {expandedAll ? 'Collapse' : 'Expand'} all
          </Button>
          <Button variant="ghost" size="sm" onClick={clearHistory}>
            <Trash2 size={14} className="mr-1" />
            Clear
          </Button>
        </div>
      </div>

      <div className="flex gap-2 items-center">
        <Input
          placeholder="Search log entries..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <div className="flex gap-1">
          <Button variant={filter === 'all' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('all')}>All</Button>
          <Button variant={filter === 'success' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('success')}>
            <CheckCircle2 size={14} className="mr-1" />Success
          </Button>
          <Button variant={filter === 'warning' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('warning')}>
            <AlertTriangle size={14} className="mr-1" />Warning
          </Button>
          <Button variant={filter === 'error' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('error')}>
            <XCircle size={14} className="mr-1" />Error
          </Button>
          <Button variant={filter === 'debug' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('debug')}>
            <Bug size={14} className="mr-1" />Debug
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {filteredSessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <Info size={32} className="mb-2" />
            <p className="text-sm">No logs yet. Run an action to see entries here.</p>
          </div>
        ) : (
          filteredSessions.map(s => (
            <SessionGroup
              key={`${s.id}-${expandedAll}`}
              session={s}
              title={getSessionTitle(s)}
              entries={getFilteredEntries(s.id)}
              defaultOpen={expandedAll}
              onSave={handleSave}
            />
          ))
        )}
      </div>
      </div>
    </TooltipProvider>
  );
}
