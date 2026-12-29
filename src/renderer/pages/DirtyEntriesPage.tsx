import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FileSpreadsheet, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { buildXlsContent, createXlsFileName } from '../lib/xlsExport';
import { useLogger } from '../state/LoggerContext';
import type { PackageDirtyEntriesData, PackageDirtyEntryData } from '../../shared/ipc-types';
import { useFittedPageSize } from '../hooks/useFittedPageSize';

interface DirtyEntriesLocationState {
  packageName?: string;
  registryName?: string;
}

const COLUMNS: Array<{ key: keyof PackageDirtyEntryData; label: string }> = [
  { key: 'trkorr', label: 'Transport' },
  { key: 'pgmid', label: 'Program ID' },
  { key: 'object', label: 'Object' },
  { key: 'objName', label: 'Object Name' },
  { key: 'as4Text', label: 'Description' },
];

function readState(locationState: unknown): DirtyEntriesLocationState {
  if (locationState) return locationState as DirtyEntriesLocationState;
  try {
    return JSON.parse(window.sessionStorage.getItem('trm:selected-dirty-package') || '{}') as DirtyEntriesLocationState;
  } catch {
    return {};
  }
}

function DirtyEntriesSkeleton(): JSX.Element {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {COLUMNS.map(column => (
              <th key={column.key} className="px-3 py-2.5 text-left">{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 7 }).map((_, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border/60 last:border-b-0">
              {COLUMNS.map(column => (
                <td key={column.key} className="px-3 py-3">
                  <Skeleton className="h-4 w-full" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function formatValue(value: string): string {
  return value?.trim() || '-';
}

export function DirtyEntriesPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const { recordDetachedSession } = useLogger();
  const state = useMemo(() => readState(location.state), [location.state]);
  const [data, setData] = useState<PackageDirtyEntriesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);

  const loadDirtyEntries = useCallback(async () => {
    if (!state.packageName) {
      setError('Package unavailable.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await window.electronAPI.getPackageDirtyEntries({
        packageName: state.packageName
      });
      setData(result);
      if (result.logSessionId || result.logFilePath) {
        recordDetachedSession('Load Dirty Entries', {
          logSessionId: result.logSessionId,
          logFilePath: result.logFilePath,
        }, result.success ? 'completed' : 'error');
      }
      if (!result.success) {
        setError(result.error || 'Unable to load dirty entries.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [recordDetachedSession, state.packageName, state.registryName]);

  useEffect(() => {
    void loadDirtyEntries();
  }, [loadDirtyEntries]);

  const entries = data?.entries || [];
  const filteredEntries = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return entries;
    return entries.filter(entry => COLUMNS.some(column => entry[column.key].toLowerCase().includes(query)));
  }, [entries, filter]);
  const { pageSize, areaRef, contentRef, bodyRef } = useFittedPageSize();
  const pageCount = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleEntries = useMemo(
    () => filteredEntries.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [filteredEntries, safePage, pageSize]
  );
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const exportToXls = useCallback(async () => {
    setExporting(true);
    setExportMessage(null);
    try {
      const fileName = createXlsFileName();
      const picked = await window.electronAPI.pickFile({
        pickerType: 'save',
        defaultName: fileName,
        extensions: ['xls'],
      });
      if (picked.canceled || !picked.filePath) return;
      const result = await window.electronAPI.writeTextFile({
        filePath: picked.filePath,
        content: buildXlsContent(
          COLUMNS.map(column => column.label),
          filteredEntries.map(entry => COLUMNS.map(column => formatValue(entry[column.key])))
        ),
      });
      setExportMessage(result.success ? `Exported ${fileName}` : result.error || 'Export failed.');
    } finally {
      setExporting(false);
    }
  }, [filteredEntries]);

  useEffect(() => {
    setPage(0);
  }, [filter, data]);

  if (!state.packageName) {
    return (
      <>
        <div className="flex h-full items-center justify-center pb-20">
          <h2 className="text-xl font-semibold">Package unavailable</h2>
        </div>
        <FloatingActionFooter onBack={() => navigate('/')} />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 items-center">
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{state.packageName}</h2>
      </div>

      <div ref={areaRef} className="min-h-0 flex-1 overflow-auto pb-20">
        {loading ? (
          <DirtyEntriesSkeleton />
        ) : error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : (
          <div ref={contentRef} className="overflow-hidden rounded-md border border-border bg-card">
            <div className="border-b border-border bg-muted/20 px-4 py-3">
              <div className="relative max-w-xs">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Search dirty entries..."
                  value={filter}
                  onChange={event => setFilter(event.target.value)}
                  className="h-8 pl-8 text-sm"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {COLUMNS.map(column => (
                      <th key={column.key} className="px-3 py-2.5 text-left">{column.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody ref={bodyRef}>
                  {visibleEntries.map((entry, rowIndex) => (
                    <tr key={`${safePage * pageSize + rowIndex}`} className="border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/35">
                      {COLUMNS.map(column => (
                        <td key={column.key} className="px-3 py-2.5 align-top text-muted-foreground">
                          {formatValue(entry[column.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {filteredEntries.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        No dirty entries found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {exportMessage || (filteredEntries.length > 0
                  ? `${safePage * pageSize + 1}-${Math.min(filteredEntries.length, (safePage + 1) * pageSize)} of ${filteredEntries.length}`
                  : '0 of 0')}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage === 0}
                  onClick={() => setPage(value => Math.max(0, value - 1))}
                >
                  Previous
                </Button>
                <span className="text-xs text-muted-foreground">Page {safePage + 1} of {pageCount}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}
                >
                  Next
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={exporting}
                  onClick={exportToXls}
                >
                  <FileSpreadsheet size={14} />
                  {exporting ? 'Exporting...' : 'Export XLS'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
      <FloatingActionFooter onBack={() => navigate(-1)} />
    </div>
  );
}
