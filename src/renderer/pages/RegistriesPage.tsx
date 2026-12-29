import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, LogOut, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useConnection } from '../state/ConnectionContext';
import {
  ConnectionDisconnectDialog,
  type ConnectionDisconnectTarget,
} from '../components/ConnectionDisconnectDialog';
import type { RegistryAliasData } from '../../shared/ipc-types';
import { useFittedPageSize } from '../hooks/useFittedPageSize';

const COLUMNS: Array<{ key: keyof RegistryAliasData; label: string }> = [
  { key: 'alias', label: 'Alias' },
  { key: 'endpointUrl', label: 'Endpoint URL' },
];

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

function ActiveDot({ active }: { active: boolean }): JSX.Element {
  return (
    <span
      aria-label={active ? 'Active' : 'Inactive'}
      className={`inline-block size-2.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-muted-foreground/45'}`}
    />
  );
}

function RegistriesSkeleton(): JSX.Element {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <th className="w-10 px-3 py-2.5 text-left">
              <span className="sr-only">Selected</span>
            </th>
            {COLUMNS.map(column => (
              <th key={column.key} className="px-3 py-2.5 text-left">{column.label}</th>
            ))}
            <th className="w-20 px-3 py-2.5 text-left">In use</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: 6 }).map((_, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border/60 last:border-b-0">
              <td className="px-3 py-3 align-top">
                <Skeleton className="h-4 w-4 rounded-sm" />
              </td>
              {COLUMNS.map(column => (
                <td key={column.key} className="px-3 py-3 align-top">
                  <Skeleton className="h-4 w-full" />
                </td>
              ))}
              <td className="px-3 py-3 align-top">
                <Skeleton className="h-2.5 w-2.5 rounded-full" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RegistriesPage(): JSX.Element {
  const navigate = useNavigate();
  const {
    isRegistryConnected,
    registryName,
    isSystemConnecting,
    isRegistryConnecting,
    isRegistryAuthenticating,
    connectRegistry,
  } = useConnection();
  const [data, setData] = useState<RegistryAliasData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAlias, setSelectedAlias] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [disconnectTarget, setDisconnectTarget] = useState<ConnectionDisconnectTarget>(null);

  const loadAliases = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      setData(await window.electronAPI.getRegistryAliases());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAliases();
  }, []);

  const selectedRow = useMemo(
    () => data.find(row => row.alias === selectedAlias) || null,
    [data, selectedAlias]
  );
  const isSelectedCurrentRegistry = Boolean(isRegistryConnected && selectedRow && selectedRow.alias === registryName);
  const canMutateSelection = Boolean(selectedRow && !isSelectedCurrentRegistry);
  const isConnectionActionActive = isSystemConnecting || isRegistryConnecting || isRegistryAuthenticating;
  const { pageSize, areaRef, contentRef, bodyRef } = useFittedPageSize();
  const pageCount = Math.max(1, Math.ceil(data.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = useMemo(
    () => data.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [data, safePage, pageSize]
  );

  useEffect(() => {
    setPage(0);
  }, [data]);

  const startRegistryAction = (
    commandId: 'registry:add' | 'registry:rm',
    prefill?: { registryName: string }
  ): void => {
    navigate(`/commands/${commandId}`, {
      state: {
        prefill,
        autoExecute: commandId === 'registry:rm',
        showBackButton: true,
        showAutomaticExecutionConfirm: commandId === 'registry:rm',
      },
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold tracking-tight">Registries</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => startRegistryAction('registry:add')}
            className="gap-2"
          >
            <Plus size={14} />
            Create
          </Button>
          <Button
            type="button"
            variant={isSelectedCurrentRegistry ? 'destructive' : 'outline'}
            size="sm"
            disabled={!selectedRow || isConnectionActionActive}
            onClick={() => {
              if (!selectedRow) return;
              if (isSelectedCurrentRegistry) {
                setDisconnectTarget('registry');
              } else {
                void connectRegistry({ alias: selectedRow.alias }).then(result => {
                  if (result.success) setSelectedAlias(null);
                });
              }
            }}
            className="gap-2"
          >
            {isRegistryConnecting
              ? <RefreshCw size={14} className="animate-spin" />
              : isSelectedCurrentRegistry
                ? <LogOut size={14} />
                : <LogIn size={14} />}
            {isRegistryConnecting ? 'Connecting...' : isSelectedCurrentRegistry ? 'Disconnect' : 'Connect'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canMutateSelection}
            onClick={() => {
              if (!selectedRow) return;
              startRegistryAction('registry:rm', { registryName: selectedRow.alias });
            }}
            className="gap-2"
          >
            <Trash2 size={14} />
            Delete
          </Button>
        </div>
      </div>

      <div ref={areaRef} className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <RegistriesSkeleton />
        ) : error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : (
          <div ref={contentRef} className="overflow-hidden rounded-md border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    <th className="w-10 px-3 py-2.5 text-left">
                      <span className="sr-only">Selected</span>
                    </th>
                    {COLUMNS.map(column => (
                      <th key={column.key} className="px-3 py-2.5 text-left">{column.label}</th>
                    ))}
                    <th className="w-20 px-3 py-2.5 text-left">In use</th>
                  </tr>
                </thead>
                <tbody ref={bodyRef}>
                  {visibleRows.map((row, rowIndex) => {
                    const isActive = Boolean(isRegistryConnected && row.alias === registryName);
                    return (
                      <tr
                        key={row.alias || safePage * pageSize + rowIndex}
                        className={`border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/35 ${selectedAlias === row.alias ? 'bg-muted/50' : ''}`}
                        onClick={() => setSelectedAlias(row.alias)}
                      >
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="checkbox"
                            checked={selectedAlias === row.alias}
                            onChange={() => setSelectedAlias(selectedAlias === row.alias ? null : row.alias)}
                            onClick={event => event.stopPropagation()}
                            className="mt-0.5 h-4 w-4 rounded border-border text-primary focus:ring-0 focus:ring-offset-0"
                            aria-label={`Select ${row.alias}`}
                          />
                        </td>
                        {COLUMNS.map(column => (
                          <td key={column.key} className="px-3 py-2.5 align-top text-muted-foreground">
                            {formatValue(row[column.key])}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 align-top">
                          <ActiveDot active={isActive} />
                        </td>
                      </tr>
                    );
                  })}
                  {data.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length + 2} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        No registries found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {pageCount > 1 && (
              <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  {safePage * pageSize + 1}-{Math.min(data.length, (safePage + 1) * pageSize)} of {data.length}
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
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <ConnectionDisconnectDialog
        target={disconnectTarget}
        onTargetChange={setDisconnectTarget}
        onDisconnect={() => setSelectedAlias(null)}
      />
    </div>
  );
}
