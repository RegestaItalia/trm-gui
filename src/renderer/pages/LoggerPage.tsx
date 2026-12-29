import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCommand } from '../state/CommandContext';
import { useLogger } from '../state/LoggerContext';
import { useInquirer } from '../state/InquirerContext';
import { useConnection } from '../state/ConnectionContext';
import { useDashboardComparison } from '../state/DashboardComparisonContext';
import { ResponseCard } from '../components/ResponseCard';
import { ValueHelp } from '../components/ValueHelp';
import { TableQuestion } from '../components/inquirer/TableQuestion';
import { TagsQuestion } from '../components/inquirer/TagsQuestion';
import { MarkdownQuestion } from '../components/inquirer/MarkdownQuestion';
import { QuestionDetails } from '../components/inquirer/QuestionDetails';
import { ReadmeRenderer } from '../components/ReadmeRenderer';
import { AnsiText, stripAnsi } from '../components/AnsiText';
import { getIconForType } from '../components/logEntryIcon';
import { LoggerTable } from '../components/LoggerTable';
import { isTreeTableData, LoggerTreeTable } from '../components/LoggerTreeTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Hourglass,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type { LoggerEntry } from '../state/types';
import type { CommandMetadata } from '../../shared/ipc-types';

function StatusIcon({ type, size = 64 }: { type: LoggerEntry['type']; size?: number }): JSX.Element {
  const { icon: Icon, className } = getIconForType(type);
  return <Icon size={size} className={className} />;
}

function LogEntryRow({
  entry,
  index,
  total,
  fade = true,
  glare = false,
}: {
  entry: LoggerEntry;
  index: number;
  total: number;
  fade?: boolean;
  glare?: boolean;
}): JSX.Element {
  const opacity = fade ? Math.max(0.35, 1 - (total - index - 1) * 0.25) : 1;
  const iconConfig = getIconForType(entry.type);
  const Icon = entry.type === 'loading' ? Hourglass : iconConfig.icon;
  const className = entry.type === 'loading' ? 'text-primary' : iconConfig.className;
  const text = entry.type === 'tree'
    ? 'Tree'
    : entry.type === 'table'
      ? 'Table'
      : entry.type === 'progressbar'
        ? getProgressTitle(entry)
        : entry.text;
  return (
    <div
      className="flex min-h-5 items-start gap-2 text-sm leading-5 transition-all duration-500"
      style={{ opacity }}
    >
      <Icon size={14} className={`mt-0.5 shrink-0 ${className}`} />
      <span className="relative min-w-0 flex-1 whitespace-pre-wrap break-words text-muted-foreground">
        <AnsiText text={text} />
        {glare ? (
          <span
            aria-hidden="true"
            className="logger-entry-glare pointer-events-none absolute inset-0 whitespace-pre-wrap break-words"
          >
            {stripAnsi(text || '')}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Step and elapsed time of a polled transport operation, under its title. The time ticks between checks. */
function TransportProgressDetails({ transport }: { transport: NonNullable<LoggerEntry['transport']> }): JSX.Element {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="-mt-3 flex w-full min-w-0 shrink-0 flex-col items-center gap-0.5 text-center text-sm text-muted-foreground">
      {transport.step && (
        <p className="max-w-full truncate" title={transport.step}><AnsiText text={transport.step} /></p>
      )}
      <p className="tabular-nums text-xs">
        {formatElapsed(now - transport.started)}
        {transport.unchangedSince && ` · unchanged since ${transport.unchangedSince}`}
      </p>
    </div>
  );
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function getProgressTitle(entry: LoggerEntry): string {
  const format = entry.progress?.format || entry.text || 'Progress';
  const title = format.split(/[\[\{\(]/, 1)[0]?.trim();
  return title || 'Progress';
}

function getProgressPercent(entry: LoggerEntry): number {
  const current = entry.progress?.current ?? 0;
  const total = entry.progress?.total ?? 0;
  if (total > 0) return clampProgress((current / total) * 100);
  return clampProgress(current);
}

/**
 * Where a progress format places the bar, with its brackets if any. trm-core 11.5.0+ draws a text bar for terminals
 * into the payload and places it with {trmBar}: the GUI draws its own bar there instead.
 */
const BAR_PLACEHOLDER = /\[[^\]]*\{(?:bar|trmBar)\}[^\]]*\]|\{(?:bar|trmBar)\}/i;

function getPayloadToken(payload: unknown, token: string): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const value = (payload as Record<string, unknown>)[token];
  if (value === undefined || value === null) return undefined;
  return String(value);
}

function formatProgressTemplateText(
  text: string,
  progress: NonNullable<LoggerEntry['progress']>,
  current: number,
  total: number | undefined,
  payload: unknown,
  percent: number,
): string {
  return text
    .replace(/\{([^}]+)\}/g, (_match, token: string) => {
      if (token === 'bar' || token === 'trmBar') return '';
      if (token === 'percentage') return String(Math.round(percent));
      if (token === 'value') return String(current);
      if (token === 'total') return typeof total === 'number' && Number.isFinite(total) ? String(total) : '';
      return getPayloadToken(payload ?? progress.payload, token) ?? '';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getProgressTemplateParts(
  progress: NonNullable<LoggerEntry['progress']>,
  current: number,
  total: number | undefined,
  payload: unknown,
  percent: number,
): { before: string; after: string } {
  const format = progress.format || 'Progress {percentage}%';
  const barMatch = BAR_PLACEHOLDER.exec(format);
  if (!barMatch || barMatch.index === undefined) {
    return {
      before: formatProgressTemplateText(format, progress, current, total, payload, percent),
      after: '',
    };
  }
  return {
    before: formatProgressTemplateText(format.slice(0, barMatch.index), progress, current, total, payload, percent),
    after: formatProgressTemplateText(format.slice(barMatch.index + barMatch[0].length), progress, current, total, payload, percent),
  };
}

function ProgressTemplateBar({
  progress,
  current = 0,
  total,
  payload,
}: {
  progress: NonNullable<LoggerEntry['progress']>;
  current?: number;
  total?: number;
  payload?: unknown;
}): JSX.Element {
  const percent = total && total > 0 ? clampProgress((current / total) * 100) : clampProgress(current);
  const template = getProgressTemplateParts(progress, current, total, payload, percent);

  return (
    <div className="contents">
      <div className="min-w-0 truncate text-sm font-medium text-foreground" title={stripAnsi(template.before)}>
        {template.before && <AnsiText text={template.before} />}
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="max-w-[160px] truncate text-left font-mono text-[11px] text-muted-foreground" title={stripAnsi(template.after)}>
        {template.after && <AnsiText text={template.after} />}
      </div>
    </div>
  );
}

function LoggerProgress({ entry }: { entry: LoggerEntry }): JSX.Element {
  const progress = entry.progress;
  if (!progress) return <></>;
  const bars = progress.bars || [];

  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(120px,1.4fr)_auto] items-center gap-3 rounded-md border border-border bg-card/80 p-4 text-left shadow-sm">
      {progress.multibar && bars.length > 0 ? (
        <div className="contents">
          {bars.map(bar => (
            <ProgressTemplateBar
              key={bar.id}
              progress={progress}
              current={bar.current}
              total={bar.total}
              payload={bar.payload}
            />
          ))}
        </div>
      ) : (
        <ProgressTemplateBar
          progress={progress}
          current={progress.current ?? 0}
          total={progress.total}
          payload={progress.payload}
        />
      )}
    </div>
  );
}

function isStoppedProgress(entry: LoggerEntry): boolean {
  return entry.type === 'progressbar' && entry.progress?.action === 'stop';
}

interface TreeNodeData {
  label: string;
  children: TreeNodeData[];
}

function treeLabel(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function normalizeTreeNode(value: unknown): TreeNodeData {
  if (!value || typeof value !== 'object') {
    return { label: treeLabel(value), children: [] };
  }

  if (Array.isArray(value)) {
    return {
      label: 'Root',
      children: value.map(normalizeTreeNode),
    };
  }

  const record = value as Record<string, unknown>;
  const childSource = record.children || record.items || record.nodes;
  const children = Array.isArray(childSource) ? childSource.map(normalizeTreeNode) : [];
  const label = record.text ?? record.label ?? record.name ?? record.title ?? record.id ?? 'Node';
  return {
    label: treeLabel(label),
    children,
  };
}

function TreeNode({ node, depth = 0 }: { node: TreeNodeData; depth?: number }): JSX.Element {
  const [open, setOpen] = useState(depth === 0);
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <button
        type="button"
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm transition-colors hover:bg-muted/60"
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
        onClick={() => {
          if (hasChildren) setOpen(value => !value);
        }}
        disabled={!hasChildren}
      >
        {hasChildren ? (
          open ? <ChevronDown size={14} className="shrink-0 text-muted-foreground" /> : <ChevronRight size={14} className="shrink-0 text-muted-foreground" />
        ) : (
          <span className="ml-[14px]" />
        )}
        <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-foreground">
          <AnsiText text={node.label} />
        </span>
      </button>
      {hasChildren && open && (
        <div>
          {node.children.map((child, index) => (
            <TreeNode key={`${child.label}-${depth}-${index}`} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function LoggerTree({ data }: { data: unknown }): JSX.Element {
  const root = useMemo(() => normalizeTreeNode(data), [data]);

  return (
    <div className="max-h-[260px] w-full overflow-y-auto overscroll-contain rounded-md border border-border bg-card/80 p-2 text-left shadow-sm md:max-h-[320px]">
      <TreeNode node={root} />
    </div>
  );
}

export function LoggerPage(): JSX.Element {
  const navigate = useNavigate();
  const { commandState, commandResult, resetCommandState } = useCommand();
  const { entries, clear } = useLogger();
  const { currentQuestion, isWaiting, submitAnswer, cancelQuestion, search } = useInquirer();
  const { markSessionCancelled } = useLogger();
  const { isSystemConnecting, isRegistryConnecting, isRegistryAuthenticating } = useConnection();
  const { isComparing } = useDashboardComparison();

  const [value, setValue] = useState<any>('');
  const [searchResults, setSearchResults] = useState<Array<{ name: string; value: unknown }>>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [commands, setCommands] = useState<CommandMetadata[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [structuredInputMode, setStructuredInputMode] = useState<'ui' | 'editor'>('ui');
  const [structuredEditorValue, setStructuredEditorValue] = useState('');
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const defaultEnterRef = useRef<() => void>(() => {});
  const visibleEntries = useMemo(() => entries.filter(entry => !entry.debug), [entries]);

  const isActionRunning = commandState.status === 'running'
    || isSystemConnecting
    || isRegistryConnecting
    || isRegistryAuthenticating
    || isComparing;
  const hasQuestion = !!(currentQuestion && isWaiting);
  const isDone = (commandState.status === 'completed' || commandState.status === 'error') && !hasQuestion;
  // Tables logged right after an important error (e.g. the objects locked in transports)
  // explain the failure: once done they are shown in the response card, whatever was logged after them.
  const importantTables = useMemo(() => {
    const tables: Array<{ entry: LoggerEntry; table: LoggerEntry }> = [];
    visibleEntries.forEach((entry, index) => {
      const next = visibleEntries[index + 1];
      if (entry.type === 'error' && entry.important && entry.text && next?.type === 'table' && next.header && next.data) {
        tables.push({ entry, table: next });
      }
    });
    return tables.reverse();
  }, [visibleEntries]);
  const activeStructuredEntry = useMemo(() => {
    if (hasQuestion) return undefined;
    const latestLoadingIndex = [...visibleEntries].reverse().findIndex(entry => entry.type === 'loading');
    const lastBlockingLoadingPosition = latestLoadingIndex >= 0 ? visibleEntries.length - 1 - latestLoadingIndex : -1;
    return [...visibleEntries]
      .map((entry, index) => ({ entry, index }))
      .reverse()
      .find(({ entry, index }) => (
        (
          (entry.type === 'tree' && entry.treeData !== undefined)
          || (entry.type === 'table' && entry.header && entry.data)
          || (entry.type === 'progressbar' && entry.progress?.action !== 'stop')
        )
        && index > lastBlockingLoadingPosition
        && !(isDone && importantTables.some(({ table }) => table.id === entry.id))
      ))
      ?.entry;
  }, [hasQuestion, isDone, importantTables, visibleEntries]);
  const hasActiveStructuredEntry = Boolean(activeStructuredEntry);
  const isLoading = isActionRunning && (visibleEntries.length === 0 || visibleEntries[visibleEntries.length - 1]?.type === 'loading');
  const primaryEntry = useMemo(() => {
    if (hasQuestion) return undefined;
    if (hasActiveStructuredEntry) return activeStructuredEntry;
    if (isLoading) return [...visibleEntries].reverse().find(entry => entry.type === 'loading');
    return [...visibleEntries].reverse().find(entry => entry.type !== 'forceStop' && !isStoppedProgress(entry));
  }, [hasQuestion, hasActiveStructuredEntry, activeStructuredEntry, isLoading, visibleEntries]);
  const commandLabel = useMemo(() => {
    return commands.find(command => command.id === commandState.command)?.title || commandState.command;
  }, [commands, commandState.command]);

  useEffect(() => {
    void window.electronAPI.getCommandMetadata().then(setCommands);
  }, []);

  const loadingText = useMemo(() => {
    if (!isLoading) return undefined;
    for (let i = visibleEntries.length - 1; i >= 0; i--) {
      if (visibleEntries[i].type === 'loading') return visibleEntries[i].text;
      if (visibleEntries[i].type !== 'forceStop') break;
    }
    return undefined;
  }, [isLoading, visibleEntries]);

  const lastNonTrivialEntries = useMemo(() => {
    return visibleEntries
      .filter(e => e.type !== 'forceStop' && e.id !== primaryEntry?.id)
      .slice(-4)
      .reverse();
  }, [primaryEntry, visibleEntries]);

  const completedPreviewEntries = useMemo(() => {
    return visibleEntries
      .filter(e => e.type !== 'forceStop' && e.id !== primaryEntry?.id)
      .slice(-4)
      .reverse();
  }, [primaryEntry, visibleEntries]);

  const importantEntries = useMemo(() => {
    return visibleEntries
      .filter(e => e.important && e.text)
      .reverse();
  }, [visibleEntries]);

  const lastEntryType = useMemo((): LoggerEntry['type'] => {
    if (hasQuestion) return 'info';
    if (hasActiveStructuredEntry) return activeStructuredEntry?.type || 'info';
    if (isLoading) return 'loading';
    return primaryEntry?.type || 'info';
  }, [hasQuestion, hasActiveStructuredEntry, activeStructuredEntry, isLoading, primaryEntry]);

  const mainMessage = useMemo((): string => {
    if (hasQuestion) return currentQuestion!.question.message;
    if (activeStructuredEntry?.type === 'tree') return activeStructuredEntry.text || '';
    if (activeStructuredEntry?.type === 'table') {
      return activeStructuredEntry.text
        || importantTables.find(({ table }) => table.id === activeStructuredEntry.id)?.entry.text
        || '';
    }
    if (activeStructuredEntry?.type === 'progressbar') return '';
    if (isLoading) return loadingText ?? 'Running...';
    if (primaryEntry?.type === 'tree') return 'Tree';
    if (primaryEntry?.type === 'table') return 'Table';
    if (primaryEntry?.type === 'progressbar') return getProgressTitle(primaryEntry);
    return primaryEntry?.text || '';
  }, [hasQuestion, currentQuestion, activeStructuredEntry, importantTables, isLoading, loadingText, primaryEntry]);

  useEffect(() => {
    if (currentQuestion) {
      const def = currentQuestion.question.default;
      if (currentQuestion.question.ui) {
        setValue(currentQuestion.question.ui.value ?? (currentQuestion.question.ui.kind === 'markdown' ? '' : []));
      } else if (currentQuestion.question.type === 'select') {
        // select is multiple, like inquirer-select-pro in the CLI
        setValue(Array.isArray(def) ? def : []);
      } else if (def !== undefined && def !== null) {
        setValue(def);
      } else if (currentQuestion.question.type === 'list' && currentQuestion.question.choices?.length) {
        setValue(currentQuestion.question.choices[0].value);
      } else {
        setValue('');
      }
      setSearchTerm('');
      setSearchResults([]);
      setValidationError(null);
      setShowCancelConfirm(false);
      setStructuredInputMode('ui');
      setStructuredEditorValue('');
      if (currentQuestion.question.hasSource && !currentQuestion.question.default) {
        performSearch('');
      }
    }
  }, [currentQuestion]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && currentQuestion && isWaiting) {
        // Enter = highlighted/default action, unless a focused control handles Enter itself
        if (e.defaultPrevented || e.shiftKey || e.isComposing) return;
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest('textarea, button, a, select, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return;
        e.preventDefault();
        defaultEnterRef.current();
        return;
      }
      if (e.key === 'Escape' && currentQuestion && isWaiting) {
        e.preventDefault();
        if (showCancelConfirm) {
          dismissCancel();
        } else {
          handleCancel();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [currentQuestion, isWaiting, showCancelConfirm]);

  useEffect(() => {
    return window.electronAPI.onInquirerValidationError((payload) => {
      if (currentQuestion && payload.id === currentQuestion.id) {
        setValidationError(payload.message);
      }
    });
  }, [currentQuestion]);

  const performSearch = useCallback(async (term: string) => {
    const results = await search(term);
    setSearchResults(results);
  }, [search]);

  const handleSearchChange = (term: string) => {
    setSearchTerm(term);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => performSearch(term), 300);
  };

  const submitAnswerAndLog = useCallback((answer: unknown) => {
    submitAnswer(answer);
  }, [submitAnswer]);

  const parseStructuredEditorValue = (): unknown | undefined => {
    try {
      const parsed = JSON.parse(structuredEditorValue);
      if (!Array.isArray(parsed)) {
        setValidationError('JSON value must be an array');
        return undefined;
      }
      return parsed;
    } catch (error) {
      setValidationError(error instanceof Error ? `Invalid JSON: ${error.message}` : 'Invalid JSON');
      return undefined;
    }
  };

  const handleSubmit = () => {
    setValidationError(null);
    const usesStructuredEditor = currentQuestion?.question.ui?.kind === 'table'
      || currentQuestion?.question.ui?.kind === 'tags';
    const answer = usesStructuredEditor && structuredInputMode === 'editor'
      ? parseStructuredEditorValue()
      : value;
    if (answer !== undefined) submitAnswerAndLog(answer);
  };

  const handleCancel = () => {
    setShowCancelConfirm(true);
  };

  const confirmCancel = () => {
    markSessionCancelled();
    cancelQuestion();
  };

  const dismissCancel = () => {
    setShowCancelConfirm(false);
  };

  const handleConfirm = (answer: boolean) => {
    submitAnswer(answer);
  };

  const handleChangelogContinue = () => {
    submitAnswer(true);
  };

  const handleSearchSelect = (result: { name: string; value: unknown }) => {
    setValue(result.value);
    submitAnswer(result.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (showCancelConfirm) {
        dismissCancel();
      } else {
        handleCancel();
      }
    }
  };

  defaultEnterRef.current = () => {
    if (!currentQuestion) return;
    const q = currentQuestion.question;
    if (showCancelConfirm) {
      // Cancelling is destructive: require an explicit click
      return;
    } else if (!q.ui && q.type === 'confirm') {
      handleConfirm(q.default === false ? false : true);
    } else if (!q.ui && q.type === 'changelog') {
      handleChangelogContinue();
    } else if (!q.ui && q.type === 'search') {
      const result = searchResults.find(r => r.value === value) ?? searchResults[0];
      if (result) handleSearchSelect(result);
    } else {
      handleSubmit();
    }
  };

  const handleBackToDashboard = () => {
    clear();
    resetCommandState();
    navigate('/');
  };

  const renderInquirer = () => {
    if (!currentQuestion) return null;
    const q = currentQuestion.question;
    const hasStructuredEditor = q.ui?.kind === 'table' || q.ui?.kind === 'tags';
    const getChoiceIndex = (choiceValue: unknown): string => {
      const index = q.choices?.findIndex(choice => Object.is(choice.value, choiceValue)) ?? -1;
      return index >= 0 ? String(index) : '';
    };

    if (showCancelConfirm) {
      return (
        <div className="w-full max-w-sm mx-auto animate-in fade-in slide-in-from-top-4 duration-500">
          <p className="text-center text-sm text-muted-foreground mb-4">Are you sure you want to cancel?</p>
          <div className="flex justify-center gap-3">
            <Button variant="outline" onClick={dismissCancel}>No</Button>
            <Button variant="destructive" onClick={confirmCancel}>Yes, cancel</Button>
          </div>
        </div>
      );
    }

    const showStructuredUi = () => {
      const parsed = parseStructuredEditorValue();
      if (parsed === undefined) return;
      setValue(parsed);
      setValidationError(null);
      setStructuredInputMode('ui');
    };

    const showStructuredEditor = () => {
      setStructuredEditorValue(JSON.stringify(value, null, 2));
      setValidationError(null);
      setStructuredInputMode('editor');
    };

    const renderInput = () => {
      if (hasStructuredEditor && structuredInputMode === 'editor') {
        return (
          <textarea
            className="min-h-[280px] w-full rounded-lg border border-input bg-transparent px-3 py-2 font-mono text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            value={structuredEditorValue}
            onChange={event => {
              setStructuredEditorValue(event.target.value);
              setValidationError(null);
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            rows={12}
            autoFocus
            spellCheck={false}
          />
        );
      }
      if (q.ui?.kind === 'table') {
        return (
          <div onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleSubmit(); } }}>
            <TableQuestion
              columns={q.ui.columns}
              value={value}
              onChange={setValue}
              addLabel={q.ui.addLabel}
            />
          </div>
        );
      }
      if (q.ui?.kind === 'markdown') {
        return (
          <MarkdownQuestion
            value={value}
            onChange={setValue}
            onSubmit={handleSubmit}
          />
        );
      }
      if (q.ui?.kind === 'tags') {
        return (
          <TagsQuestion
            value={value}
            onChange={setValue}
            onSubmit={handleSubmit}
            textCase={q.ui.case}
          />
        );
      }
      if (q.valueHelp && (q.type === 'input' || !q.type)) {
        const valueHelp = q.valueHelp;
        return (
          <ValueHelp
            value={value ?? ''}
            onChange={setValue}
            allowInput
            source={{
              valueKey: valueHelp.key,
              columns: valueHelp.columns?.map(column => ({ key: column.name, label: column.label || column.name })),
              load: ({ search, offset, limit }) =>
                window.electronAPI.inquirerValueHelp({ valueHelpId: valueHelp.id, ctx: { search: search || undefined, offset, limit } }),
            }}
          />
        );
      }
      switch (q.type) {
        case 'changelog':
          // the changelog Markdown is the question default
          return (
            <div className="max-h-[480px] overflow-auto rounded-lg border border-input bg-card px-4 py-3 text-left">
              <ReadmeRenderer content={typeof q.default === 'string' ? q.default : ''} untrusted />
            </div>
          );
        case 'confirm': {
          const confirmDefault = q.default === false ? false : true;
          return (
            <div className="flex gap-3 justify-center pt-1">
              <Button
                variant={confirmDefault === false ? 'default' : 'outline'}
                onClick={() => handleConfirm(false)}
                className="min-w-[80px]"
              >
                No
              </Button>
              <Button
                variant={confirmDefault === true ? 'default' : 'outline'}
                onClick={() => handleConfirm(true)}
                className="min-w-[80px]"
              >
                Yes
              </Button>
            </div>
          );
        }
        case 'password':
          return (
            <Input
              type="password"
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              className="text-center"
            />
          );
        case 'select': {
          const selected: unknown[] = Array.isArray(value) ? value : [];
          const isSelected = (choiceValue: unknown) => selected.some(v => Object.is(v, choiceValue));
          const toggleChoice = (choiceValue: unknown) => {
            setValue(isSelected(choiceValue) ? selected.filter(v => !Object.is(v, choiceValue)) : [...selected, choiceValue]);
          };
          return (
            <div className="max-h-64 w-full overflow-y-auto rounded-lg border bg-popover" onKeyDown={handleKeyDown}>
              {q.choices?.map((c, i) => (
                <label
                  key={i}
                  className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <input
                    type="checkbox"
                    checked={isSelected(c.value)}
                    onChange={() => toggleChoice(c.value)}
                    autoFocus={i === 0}
                    className="h-4 w-4 accent-primary"
                  />
                  {c.name}
                </label>
              ))}
            </div>
          );
        }
        case 'list':
          return (
            <Select
              value={getChoiceIndex(value)}
              onValueChange={v => setValue(q.choices?.[Number(v)]?.value)}
            >
              <SelectTrigger
                className="w-full max-w-xs mx-auto"
                autoFocus
                onKeyDown={e => {
                  // Radix opens the menu on Enter; keep Space/arrows for that and submit on Enter
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
              >
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent>
                {q.choices?.map((c, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        case 'search':
          return (
            <div className="w-full max-w-sm mx-auto space-y-2">
              <Input
                type="text"
                value={searchTerm}
                onChange={e => handleSearchChange(e.target.value)}
                placeholder="Type to search..."
                autoFocus
              />
              <div className="max-h-48 overflow-y-auto rounded-lg border bg-popover">
                {searchResults.map((r, i) => (
                  <div
                    key={i}
                    className={`cursor-pointer px-3 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${value === r.value ? 'bg-accent font-medium text-accent-foreground' : ''}`}
                    onClick={() => handleSearchSelect(r)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleSearchSelect(r); } }}
                    tabIndex={0}
                  >
                    {r.name}
                  </div>
                ))}
                {searchTerm && searchResults.length === 0 && (
                  <div className="px-3 py-4 text-center text-sm text-muted-foreground">No results found</div>
                )}
              </div>
            </div>
          );
        case 'editor':
          return (
            <textarea
              className="min-h-[120px] w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleSubmit(); } }}
              rows={5}
              autoFocus
            />
          );
        case 'input':
        default:
          return (
            <Input
              type="text"
              value={value}
              onChange={e => setValue(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              className="text-center"
            />
          );
      }
    };

    const isChangelog = !q.ui && q.type === 'changelog';
    const showFooter = Boolean(q.ui) || (q.type !== 'confirm' && q.type !== 'search');

    return (
      <div className={`w-full ${q.ui?.kind === 'table' || q.ui?.kind === 'markdown' || hasStructuredEditor || isChangelog ? '' : 'max-w-sm'} mx-auto animate-in fade-in slide-in-from-top-4 duration-500`}>
        {hasStructuredEditor && (
          <div className="mb-3 flex justify-end">
            <div className="inline-flex rounded-md border border-border bg-muted/30 p-0.5" aria-label="Input mode">
              <Button
                type="button"
                variant={structuredInputMode === 'ui' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 rounded-sm px-3"
                aria-pressed={structuredInputMode === 'ui'}
                disabled={structuredInputMode === 'ui'}
                onClick={showStructuredUi}
              >
                UI
              </Button>
              <Button
                type="button"
                variant={structuredInputMode === 'editor' ? 'default' : 'ghost'}
                size="sm"
                className="h-7 rounded-sm px-3"
                aria-pressed={structuredInputMode === 'editor'}
                disabled={structuredInputMode === 'editor'}
                onClick={showStructuredEditor}
              >
                JSON
              </Button>
            </div>
          </div>
        )}
        {renderInput()}
        {validationError && (
          <div className="mt-2 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive text-center">
            {validationError}
          </div>
        )}
        {showFooter && isChangelog && (
          <div className="flex justify-between gap-3 mt-4">
            <Button variant="outline" onClick={handleCancel}>Cancel</Button>
            <Button onClick={handleChangelogContinue}>Continue</Button>
          </div>
        )}
        {showFooter && !isChangelog && (
          <div className="flex justify-center gap-3 mt-4">
            <Button variant="outline" onClick={handleCancel}>Cancel</Button>
            <Button onClick={handleSubmit}>OK</Button>
          </div>
        )}
      </div>
    );
  };

  const showsTreeTable = !hasQuestion && activeStructuredEntry?.type === 'tree' && isTreeTableData(activeStructuredEntry.treeData);
  // context of the question (e.g. what a confirmation deletes): only logged in the CLI, shown above the question here
  const questionDetails = hasQuestion && !showCancelConfirm ? currentQuestion?.question.details : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* m-auto centers the content while it fits; once taller or wider it scrolls instead of being clipped */}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto px-6 py-4">
        <div className={`m-auto flex w-full min-w-0 flex-col items-center gap-5 ${showsTreeTable ? 'h-full min-h-[360px] max-w-5xl' : hasQuestion && (currentQuestion?.question.ui?.kind === 'table' || currentQuestion?.question.ui?.kind === 'markdown' || (!currentQuestion?.question.ui && currentQuestion?.question.type === 'changelog')) ? 'max-w-4xl' : questionDetails ? 'max-w-3xl' : 'max-w-lg'} animate-in fade-in slide-in-from-top-4 duration-700`}>
          <div className="shrink-0"><StatusIcon type={lastEntryType} size={64} /></div>
          {questionDetails && <QuestionDetails details={questionDetails} />}
          {mainMessage && (
            <p className="shrink-0 text-lg text-center font-medium text-foreground"><AnsiText text={mainMessage} /></p>
          )}
          {isLoading && !hasActiveStructuredEntry && primaryEntry?.transport && (
            <TransportProgressDetails transport={primaryEntry.transport} />
          )}
          {hasQuestion && renderInquirer()}
          {showsTreeTable && (
            <LoggerTreeTable key={activeStructuredEntry!.id} data={activeStructuredEntry!.treeData} className="min-h-[220px] flex-1" />
          )}
          {!hasQuestion && !showsTreeTable && activeStructuredEntry?.type === 'tree' && (
            <LoggerTree data={activeStructuredEntry.treeData} />
          )}
          {!hasQuestion && activeStructuredEntry?.type === 'table' && (
            <LoggerTable header={activeStructuredEntry.header} data={activeStructuredEntry.data} />
          )}
          {!hasQuestion && activeStructuredEntry?.type === 'progressbar' && (
            <LoggerProgress entry={activeStructuredEntry} />
          )}
          {isDone && completedPreviewEntries.length > 0 && (
            <div className="relative mt-4 w-full shrink-0 border-t pt-4">
              <div className="overflow-hidden pr-1">
                <div className="space-y-1.5">
                  {completedPreviewEntries.map((entry, i) => (
                    <LogEntryRow
                      key={entry.id}
                      entry={entry}
                      index={i}
                      total={completedPreviewEntries.length}
                      fade={false}
                      glare={i === 0}
                    />
                  ))}
                </div>
              </div>
              {completedPreviewEntries.length >= 2 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-b from-transparent via-background/75 to-background" />
              )}
            </div>
          )}
          {!hasQuestion && !isDone && lastNonTrivialEntries.length > 0 && (
            <div className="relative mt-4 w-full shrink-0 border-t pt-4">
              <div className="max-h-[98px] overflow-hidden pr-1">
                <div className="space-y-1.5">
                  {lastNonTrivialEntries.map((entry, i) => (
                    <LogEntryRow
                      key={entry.id}
                      entry={entry}
                      index={i}
                      total={lastNonTrivialEntries.length}
                      fade={false}
                      glare={i === 0}
                    />
                  ))}
                </div>
              </div>
              {lastNonTrivialEntries.length >= 2 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-b from-transparent to-background" />
              )}
            </div>
          )}
        </div>
      </div>
      {isDone && commandResult && (
        <>
          {/* the result card scrolls on its own; it may shrink so the footer below always fits */}
          <div className="max-h-[45%] min-h-0 overflow-y-auto border-t border-border px-6 py-4">
            <ResponseCard result={commandResult} command={commandLabel} importantEntries={importantEntries} importantTables={importantTables} />
          </div>
          {/* footer pinned to the bottom of the page, never scrolled away */}
          <div className="flex shrink-0 justify-center border-t border-border bg-background px-6 py-3">
            <Button onClick={handleBackToDashboard}>
              <ArrowLeft data-icon="inline-start" />
              Back to Dashboard
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
