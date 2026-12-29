import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { ReleaseDiffEntry, ReleaseDiffObject, ReleaseDiffReport, ReleaseDiffStatus } from '../../shared/releaseDiff';

const STATUS_ORDER: ReleaseDiffStatus[] = ['modified', 'added', 'removed', 'indeterminate'];
const OBJECTS_PER_PAGE = 100;

const STATUS_CLASSES: Record<ReleaseDiffStatus, string> = {
  added: 'border-green-600/40 text-green-700 dark:text-green-400',
  removed: 'border-red-600/40 text-red-700 dark:text-red-400',
  modified: 'border-blue-600/40 text-blue-700 dark:text-blue-400',
  indeterminate: 'border-border text-muted-foreground',
  unchanged: 'border-border text-muted-foreground',
};

function StatusBadge({ status }: { status: ReleaseDiffStatus }): JSX.Element {
  return <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs capitalize ${STATUS_CLASSES[status]}`}>{status}</span>;
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.length ? value : '(empty)';
  if (typeof value === 'object') {
    const v = value as { display?: string; hex?: string };
    if (typeof v.display === 'string') return `${v.display} (uncertain)`;
    if (typeof v.hex === 'string') return `0x${v.hex}`;
    return JSON.stringify(value);
  }
  return String(value);
}

function omissionText(entry: ReleaseDiffEntry): string {
  const summary = Object.entries(entry.changeSummary || {})
    .map(([key, value]) => `${key} ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(', ');
  return `Diff omitted because it is too large${summary ? ` (${summary})` : ''}.`;
}

function EntryDetail({ entry }: { entry: ReleaseDiffEntry }): JSX.Element {
  const kind = entry.kind === 'opaque' ? 'rendered payload differences' : entry.kind === 'operations' ? 'import operations' : entry.kind;
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <span className="min-w-0 break-all font-mono">{entry.name}</span>
        <span className="text-xs text-muted-foreground">{kind}</span>
        <StatusBadge status={entry.status} />
        {entry.fidelity === 'rendered' && <span className="text-xs text-muted-foreground">uncertain</span>}
      </div>
      {entry.omission ? (
        <p className="text-xs text-muted-foreground">{omissionText(entry)}</p>
      ) : entry.hunks ? (
        <div className="overflow-x-auto rounded border border-border bg-muted/30 font-mono text-xs">
          {entry.hunks.map((hunk, index) => (
            <div key={index}>
              <div className="bg-muted px-2 py-1 text-muted-foreground">{`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`}</div>
              {hunk.lines.map((line, lineIndex) => (
                <div
                  key={lineIndex}
                  className={`flex whitespace-pre ${line.kind === 'add' ? 'bg-green-500/10' : line.kind === 'delete' ? 'bg-red-500/10' : ''}`}
                >
                  <span className="w-10 shrink-0 select-none pr-2 text-right text-muted-foreground">{line.oldLine ?? ''}</span>
                  <span className="w-10 shrink-0 select-none pr-2 text-right text-muted-foreground">{line.newLine ?? ''}</span>
                  <span className="w-4 shrink-0 select-none">{line.kind === 'add' ? '+' : line.kind === 'delete' ? '−' : ' '}</span>
                  <span>{line.text}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : entry.rows ? (
        <div className="space-y-2 text-xs">
          {entry.keyMode === 'multiset' && (
            <p className="text-muted-foreground">Rows of this table cannot be matched by key; they are listed as added or removed.</p>
          )}
          {entry.rows.map((row, index) => (
            <div key={index} className="min-w-0 rounded border border-border p-2">
              <div className="mb-1 flex min-w-0 flex-wrap items-center gap-2">
                <StatusBadge status={row.status} />
                {row.count && row.count > 1 ? <span className="text-muted-foreground">{`× ${row.count}`}</span> : null}
                {row.key && (
                  <span className="min-w-0 break-all font-mono">
                    {Object.entries(row.key).map(([field, value]) => `${field}=${valueText(value)}`).join(', ')}
                  </span>
                )}
              </div>
              {row.fields?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full font-mono">
                    <thead>
                      <tr className="text-left text-muted-foreground"><th className="pr-2">Field</th><th className="pr-2">Before</th><th>After</th></tr>
                    </thead>
                    <tbody>
                      {row.fields.map(field => (
                        <tr key={field.field} className="align-top">
                          <td className="pr-2">{field.field}</td>
                          <td className="break-all pr-2 text-red-700 dark:text-red-400">{valueText(field.before)}</td>
                          <td className="break-all text-green-700 dark:text-green-400">{valueText(field.after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (row.before || row.after) ? (
                <p className="break-all font-mono text-muted-foreground">
                  {Object.entries((row.after || row.before) as Record<string, unknown>).map(([field, value]) => `${field}=${valueText(value)}`).join(' · ')}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <ul className="space-y-1 font-mono text-xs">
          {(entry.added || entry.removed)
            ? [...(entry.removed || []).map(v => ['−', v] as const), ...(entry.added || []).map(v => ['+', v] as const)].map(([label, value], index) => (
              <li key={index} className="break-all"><span className="mr-2 text-muted-foreground">{label}</span>{valueText(value)}</li>
            ))
            : (
              <li className="break-all">{valueText(entry.before)} → {valueText(entry.after)}</li>
            )}
        </ul>
      )}
    </div>
  );
}

function ObjectItem({ object, entries, open }: { object: ReleaseDiffObject; entries: ReleaseDiffEntry[]; open: boolean }): JSX.Element {
  return (
    <details className="group min-w-0 rounded-md border border-border bg-card" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 hover:bg-muted/35">
        <ChevronRight size={14} className="shrink-0 transition-transform group-open:rotate-90" />
        <span className="w-20 shrink-0 truncate font-mono text-xs text-muted-foreground" title={object.type}>{object.type}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm" title={object.name}>{object.name}</span>
        {object.fidelity === 'rendered' && <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">uncertain</span>}
        <StatusBadge status={object.status} />
      </summary>
      <div className="min-w-0 space-y-4 border-t border-border p-3">
        {entries.length ? entries.map(entry => <EntryDetail key={entry.id} entry={entry} />) : (
          <p className="text-sm text-muted-foreground">
            {object.status === 'added' ? 'The object is only in the newer release.'
              : object.status === 'removed' ? 'The object is only in the older release.'
                : 'Details are not included in this comparison.'}
          </p>
        )}
      </div>
    </details>
  );
}

interface ReleaseDiffViewProps {
  report: ReleaseDiffReport;
  /** Static preview (Pro prompt): no filters, nothing interactive. */
  preview?: boolean;
}

/** Changed objects of a release diff, filterable by status and name, with their source and table changes. */
export function ReleaseDiffView({ report, preview = false }: ReleaseDiffViewProps): JSX.Element {
  const [status, setStatus] = useState<ReleaseDiffStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(OBJECTS_PER_PAGE);
  const entries = useMemo(() => new Map(report.entries.map(entry => [entry.id, entry])), [report]);
  const changed = useMemo(() => report.objects.filter(object => object.status !== 'unchanged'), [report]);
  const objects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return changed
      .filter(object => (status === 'all' || object.status === status)
        && (!q || object.name.toLowerCase().includes(q) || object.type.toLowerCase().includes(q)))
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
        || a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  }, [changed, status, query]);
  const policy = report.comparison?.detailPolicy;
  const partial = report.before?.coverage?.completeLogs === false || report.after?.coverage?.completeLogs === false;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {(['all', ...STATUS_ORDER] as const).map(value => {
          const count = value === 'all' ? changed.length : report.summary.objects[value] || 0;
          if (value !== 'all' && !count) return null;
          return (
            <button
              key={value}
              type="button"
              disabled={preview}
              aria-pressed={status === value}
              onClick={() => { setStatus(value); setLimit(OBJECTS_PER_PAGE); }}
              className={`rounded-full border px-3 py-1 text-xs capitalize ${status === value ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-muted'}`}
            >
              {`${value} (${count})`}
            </button>
          );
        })}
        {!preview && changed.length > 10 && (
          <div className="relative w-full max-w-xs sm:ml-auto">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Filter objects..."
              value={query}
              onChange={event => { setQuery(event.target.value); setLimit(OBJECTS_PER_PAGE); }}
              className="h-8 pl-8 text-sm"
            />
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1 text-xs text-muted-foreground">
        {policy?.mode === 'summary-only' && <p>This comparison is too large for line-level details; every changed object is still listed.</p>}
        {policy?.mode !== 'summary-only' && policy?.omittedEntries ? <p>{`${policy.omittedEntries} diffs are summarized because they are too large.`}</p> : null}
        {partial && <p>Some release logs are incomplete, so absent content is marked indeterminate.</p>}
        <p>Compared from the releases' transport exports: added or removed means present or absent in an export; “uncertain” marks content the export could not reproduce exactly.</p>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-auto">
        {changed.length === 0 ? (
          <p className="text-sm text-muted-foreground">No differences between these releases.</p>
        ) : objects.length === 0 ? (
          <p className="text-sm text-muted-foreground">No objects match the filter.</p>
        ) : (
          <>
            {objects.slice(0, limit).map(object => (
              <ObjectItem
                key={object.id}
                object={object}
                entries={object.entryIds.map(id => entries.get(id)).filter((entry): entry is ReleaseDiffEntry => Boolean(entry))}
                open={preview || objects.length <= 5}
              />
            ))}
            {objects.length > limit && (
              <button
                type="button"
                className="w-full rounded-md border border-border p-2 text-sm hover:bg-muted"
                onClick={() => setLimit(value => value + OBJECTS_PER_PAGE)}
              >
                {`Show more (${objects.length - limit} remaining)`}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
