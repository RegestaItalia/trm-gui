import { useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type ValueHelpType = 'registry-aliases' | 'system-aliases';

type ValueHelpRow = Record<string, unknown>;

export interface ValueHelpLoadRequest {
  search: string;
  offset: number;
  limit: number;
}

export interface ValueHelpLoadResult {
  rows: ValueHelpRow[];
  hasMore: boolean;
}

export interface ValueHelpSource {
  valueKey: string;
  columns?: Array<{ key: string; label: string }>;
  load: (request: ValueHelpLoadRequest) => Promise<ValueHelpLoadResult>;
}

const PAGE_SIZE = 100;
const SEARCH_DEBOUNCE_MS = 300;

function staticSource(
  valueKey: string,
  columns: Array<{ key: string; label: string }>,
  loadAll: () => Promise<ValueHelpRow[]>
): ValueHelpSource {
  return {
    valueKey,
    columns,
    load: async ({ search, offset, limit }) => {
      const query = search.trim().toLowerCase();
      const all = await loadAll();
      const filtered = query ? all.filter(row => getRowSearchText(row).includes(query)) : all;
      return { rows: filtered.slice(offset, offset + limit), hasMore: offset + limit < filtered.length };
    },
  };
}

const PRESET_SOURCES: Record<ValueHelpType, ValueHelpSource> = {
  'system-aliases': staticSource(
    'alias',
    [
      { key: 'alias', label: 'Alias' },
      { key: 'type', label: 'Type' },
    ],
    async () => (await window.electronAPI.getSystemAliases()) as unknown as ValueHelpRow[]
  ),
  'registry-aliases': staticSource(
    'alias',
    [
      { key: 'alias', label: 'Alias' },
      { key: 'endpointUrl', label: 'Endpoint URL' },
    ],
    async () => (await window.electronAPI.getRegistryAliases()) as unknown as ValueHelpRow[]
  ),
};

function getRowSearchText(row: ValueHelpRow): string {
  return Object.values(row).join(' ').toLowerCase();
}

function rowCellValue(row: ValueHelpRow, key: string): string {
  const value = row[key];
  return value === undefined || value === null ? '' : String(value);
}

export function ValueHelp({
  id,
  value,
  onChange,
  onSelectRow,
  type,
  source,
  allowInput,
  disabled,
  placeholder,
  className,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSelectRow?: (row: ValueHelpRow) => void;
  type?: ValueHelpType;
  source?: ValueHelpSource;
  allowInput?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ValueHelpRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const resolvedSource = source ?? (type ? PRESET_SOURCES[type] : undefined);
  const sourceRef = useRef(resolvedSource);
  sourceRef.current = resolvedSource;
  const valueRef = useRef(value);
  valueRef.current = value;
  const requestSeqRef = useRef(0);
  const stateRef = useRef({ rows, hasMore, loading, search: debouncedSearch });
  stateRef.current = { rows, hasMore, loading, search: debouncedSearch };
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLTableRowElement | null>(null);

  const loadPage = (offset: number, searchTerm: string) => {
    const currentSource = sourceRef.current;
    if (!currentSource) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    currentSource
      .load({ search: searchTerm, offset, limit: PAGE_SIZE })
      .then(result => {
        if (seq !== requestSeqRef.current) return;
        setRows(prev => (offset === 0 ? result.rows : prev.concat(result.rows)));
        setHasMore(result.hasMore);
        if (offset === 0 && valueRef.current) {
          const valueKey = currentSource.valueKey;
          const index = result.rows.findIndex(row => rowCellValue(row, valueKey) === valueRef.current);
          if (index >= 0) setSelectedIndex(index);
        }
      })
      .catch(err => {
        if (seq !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
        setHasMore(false);
      })
      .finally(() => {
        if (seq === requestSeqRef.current) setLoading(false);
      });
  };

  useEffect(() => {
    if (!open) return;
    const timeout = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [open, search]);

  useEffect(() => {
    if (!open) {
      requestSeqRef.current++;
      return;
    }
    setRows([]);
    setHasMore(false);
    setSelectedIndex(null);
    loadPage(0, debouncedSearch);
  }, [open, debouncedSearch, reloadToken]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!open || !sentinel) return;
    const observer = new IntersectionObserver(entries => {
      const current = stateRef.current;
      if (entries.some(entry => entry.isIntersecting) && current.hasMore && !current.loading) {
        loadPage(current.rows.length, current.search);
      }
    }, { root: scrollRef.current, rootMargin: '0px 0px 120px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, hasMore, loading, rows.length]);

  const openDialog = () => {
    setSearch('');
    setDebouncedSearch('');
    setError(null);
    setOpen(true);
  };

  const columns = resolvedSource?.columns?.length
    ? resolvedSource.columns
    : Object.keys(rows[0] || {}).map(key => ({ key, label: key }));
  const valueKey = resolvedSource?.valueKey || columns[0]?.key || '';
  const selectedRow = selectedIndex !== null ? rows[selectedIndex] ?? null : null;

  const chooseRow = (row: ValueHelpRow | null) => {
    if (!row) return;
    onChange(rowCellValue(row, valueKey));
    onSelectRow?.(row);
    setOpen(false);
  };

  return (
    <>
      <div className={cn('flex', className)}>
        <Input
          id={id}
          value={value}
          readOnly={!allowInput}
          onChange={allowInput ? event => onChange(event.target.value) : undefined}
          disabled={disabled}
          placeholder={placeholder}
          className="rounded-r-none"
        />
        <Button
          type="button"
          variant="outline"
          className="rounded-l-none border-l-0 px-3"
          onClick={openDialog}
          disabled={disabled || !resolvedSource}
          aria-label="Open value help"
        >
          <Search size={16} />
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[calc(100vh-4rem)] max-h-[720px] flex-col overflow-hidden sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Select a value</DialogTitle>
            <DialogDescription>Choose an entry from the list or search to narrow the results.</DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search..."
                className="pl-9"
              />
            </div>

            <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {columns.map(column => (
                      <th key={column.key} className="px-3 py-2.5 text-left">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr
                      key={index}
                      className={cn(
                        'cursor-pointer border-b border-border/60 last:border-b-0 hover:bg-muted/40',
                        index === selectedIndex && 'bg-muted/60'
                      )}
                      onClick={() => setSelectedIndex(index)}
                      onDoubleClick={() => chooseRow(row)}
                    >
                      {columns.map(column => (
                        <td key={column.key} className="px-3 py-2.5 text-muted-foreground">
                          {rowCellValue(row, column.key)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {hasMore && !error && (
                    <tr ref={sentinelRef}>
                      <td colSpan={Math.max(columns.length, 1)} className="px-4 py-3 text-center text-xs text-muted-foreground">
                        {loading ? 'Loading more...' : ''}
                      </td>
                    </tr>
                  )}
                  {loading && rows.length === 0 && (
                    <tr>
                      <td colSpan={Math.max(columns.length, 1)} className="px-4 py-6 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-2">
                          <Loader2 size={14} className="animate-spin" />
                          Loading values...
                        </span>
                      </td>
                    </tr>
                  )}
                  {error && (
                    <tr>
                      <td colSpan={Math.max(columns.length, 1)} className="px-4 py-6 text-sm text-destructive">
                        {error}{' '}
                        <Button variant="link" className="h-auto p-0" onClick={() => setReloadToken(token => token + 1)}>
                          Retry
                        </Button>
                      </td>
                    </tr>
                  )}
                  {!loading && !error && rows.length === 0 && (
                    <tr>
                      <td colSpan={Math.max(columns.length, 1)} className="px-4 py-6 text-center text-sm text-muted-foreground">
                        No values found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => chooseRow(selectedRow)} disabled={!selectedRow}>
              Use selected
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
