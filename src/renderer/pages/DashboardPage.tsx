import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConnection } from '../state/ConnectionContext';
import { useDashboardComparison } from '../state/DashboardComparisonContext';
import { useLogger } from '../state/LoggerContext';
import { compare as compareSemver, valid as validSemver } from 'semver';
import { DropdownMenu } from 'radix-ui';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FileText, RefreshCw, Package, ArrowUp, AlertTriangle, Search, FileBox, Rocket, Lock, FileDown, Diff, GitCompare, GitCompareArrows, Check, ChevronDown, Columns3, Link2Off, HardDrive } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { DashboardData } from '../../shared/ipc-types';
import {
  ensureDashboardDataCacheKey,
  getCachedDashboardData,
  getDashboardCacheKey,
  getDashboardIncludeLocals,
  isDashboardDataRequestInFlight,
  requestDashboardData,
  resetDashboardDataCache,
  setDashboardIncludeLocals,
  subscribeToDashboardData,
} from '../state/dashboardDataCache';
import { useFittedPageSize } from '../hooks/useFittedPageSize';
import { COMPARE_STATE_KEY } from './ComparePage';
import { getComparedVersionClass } from '../lib/versionIndicators';
import logonImageUrl from '@/assets/logon.png';
import sapIconUrl from '@/assets/sap.svg';

const DASHBOARD_COLUMNS = [
  { key: 'package', label: 'Package', width: '1.5fr' },
  { key: 'registry', label: 'Registry', width: '1fr' },
  { key: 'version', label: 'Version', width: '0.8fr' },
  { key: 'compare', label: 'Compare', width: '1.4fr' },
  { key: 'sapPackage', label: 'SAP Package', width: '1fr' },
  { key: 'transport', label: 'Transport', width: '1fr' },
] as const;
type DashboardColumnKey = typeof DASHBOARD_COLUMNS[number]['key'];

function DashboardTableSkeleton({ rows = 7, columns }: { rows?: number; columns: readonly typeof DASHBOARD_COLUMNS[number][] }): JSX.Element {
  return (
    <div className="space-y-0">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="grid gap-3 border-b border-border/60 px-3 py-3"
          style={{ gridTemplateColumns: columns.map(column => column.width).join(' ') }}
        >
          {columns.map(column => column.key === 'package' ? (
            <div key={column.key} className="flex items-center gap-2">
              <Skeleton className="size-4 shrink-0 rounded-sm" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ) : <Skeleton key={column.key} className="h-4" />)}
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton({ columns }: { columns: readonly typeof DASHBOARD_COLUMNS[number][] }): JSX.Element {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="fiori-card flex items-center gap-3 rounded-md bg-card px-4 py-3">
            <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-6 w-16" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
        ))}
      </div>

      <div className="fiori-card overflow-hidden rounded-md bg-card">
        <div className="border-b border-border bg-muted/20 px-4 py-3">
          <Skeleton className="h-8 max-w-xs" />
        </div>
        <DashboardTableSkeleton columns={columns} />
      </div>
    </div>
  );
}

type DashboardPackage = NonNullable<DashboardData['packages']>[number];

/** The installed release differs from the latest one in the registry: they can be compared. */
function canCompareWithLatest(p: DashboardPackage): boolean {
  return p.foundInRegistry === true && Boolean(p.latestInRegistry) && p.latestInRegistry !== p.version;
}

function hasUpdateAvailable(p: DashboardPackage): boolean {
  if (p.latestAllowedVersion !== undefined) {
    const installedVersion = validSemver(p.version);
    const allowedVersion = validSemver(p.latestAllowedVersion);
    return p.foundInRegistry === true
      && Boolean(installedVersion && allowedVersion && compareSemver(allowedVersion, installedVersion) > 0);
  }
  return p.foundInRegistry === true && p.latestInstalled === false && p.updateBlocked !== true;
}

/** An installed package depends on this one with a range the installed release doesn't satisfy. */
function hasDependencyConflict(p: DashboardPackage): boolean {
  return Boolean(p.conflictingDependants?.length);
}

function hasBlockedUpdate(p: DashboardPackage): boolean {
  return p.foundInRegistry === true && p.updateBlocked === true;
}

function getDashboardPackagePriority(p: DashboardPackage): number {
  const packageName = p.name.trim().toLowerCase();
  const isPublicRegistry = p.registryName.trim().toLowerCase() === 'public';
  if (isPublicRegistry && packageName === 'trm-server') return 0;
  if (isPublicRegistry && packageName === 'trm-rest') return 1;
  if (hasUpdateAvailable(p)) return 2;
  return 3;
}

function compareDashboardPackages(a: DashboardPackage, b: DashboardPackage): number {
  return getDashboardPackagePriority(a) - getDashboardPackagePriority(b);
}

function getComparisonPackageKey(name: string, registryName: string): string {
  return `${registryName}\u0000${name}`;
}

export function DashboardPage(): JSX.Element {
  const navigate = useNavigate();
  const { isSystemConnected, systemName, systemType, systemClient, registryName } = useConnection();
  const {
    systems: comparisonSystems,
    selectedDestinations: selectedComparisonDestinations,
    isComparing,
    compareSystem,
    setSystemSelected,
  } = useDashboardComparison();
  const { startSession, endSession, markSessionError, setCurrentSessionFile, recordDetachedSession } = useLogger();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const cachedDashboard = useSyncExternalStore(subscribeToDashboardData, getCachedDashboardData, getCachedDashboardData);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('');
  const [dirtyOnly, setDirtyOnly] = useState(false);
  const [updatesOnly, setUpdatesOnly] = useState(false);
  const [includeLocals, setIncludeLocals] = useState(getDashboardIncludeLocals);
  const [page, setPage] = useState(0);
  const [columnVisibility, setColumnVisibility] = useState<Partial<Record<DashboardColumnKey, boolean>>>({});
  const [selectedPackage, setSelectedPackage] = useState<NonNullable<DashboardData['packages']>[number] | null>(null);
  const [blockedUpdatePackage, setBlockedUpdatePackage] = useState<NonNullable<DashboardData['packages']>[number] | null>(null);
  const [conflictPackage, setConflictPackage] = useState<NonNullable<DashboardData['packages']>[number] | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const restoreSearchFocusRef = useRef(false);
  const connectedDashboardRef = useRef<HTMLDivElement>(null);
  const dashboardTableRef = useRef<HTMLDivElement | null>(null);
  const { pageSize, areaRef: tableAreaRef, contentRef: tableContentRef, bodyRef: tableBodyRef } = useFittedPageSize();
  const setDashboardTableRef = useCallback((node: HTMLDivElement | null) => {
    dashboardTableRef.current = node;
    tableContentRef(node);
  }, [tableContentRef]);

  const loadDashboard = useCallback(async (refresh = false) => {
    if (!isSystemConnected) return;
    ensureDashboardDataCacheKey(getDashboardCacheKey(systemName, systemType));
    const cached = getCachedDashboardData();
    if (!refresh && cached) {
      setDashboard(cached);
      return;
    }
    // A refresh started elsewhere (e.g. after an update) is still running: wait for it, it logs itself.
    const joinsRunningRead = !refresh && isDashboardDataRequestInFlight();
    if (refresh) startSession('Refresh Dashboard');
    setLoading(refresh || !cached);
    try {
      const data = await requestDashboardData(refresh);
      setDashboard(data);
      if (refresh && (data.logSessionId || data.logFilePath)) {
        setCurrentSessionFile({
          logSessionId: data.logSessionId,
          logFilePath: data.logFilePath,
        });
        if (!data.connected) {
          markSessionError();
        }
      } else if (!refresh && !joinsRunningRead && (data.logSessionId || data.logFilePath)) {
        recordDetachedSession('Load Dashboard', {
          logSessionId: data.logSessionId,
          logFilePath: data.logFilePath,
        }, data.connected ? 'completed' : 'error');
      }
    } catch {
      if (refresh) markSessionError();
    } finally {
      setLoading(false);
      if (refresh) endSession();
    }
  }, [endSession, isSystemConnected, markSessionError, recordDetachedSession, setCurrentSessionFile, startSession, systemName, systemType]);

  useEffect(() => {
    if (!isSystemConnected) {
      resetDashboardDataCache();
      setDashboard(null);
      setLoading(false);
    }
  }, [isSystemConnected]);

  useEffect(() => {
    if (isSystemConnected) loadDashboard();
  }, [isSystemConnected, loadDashboard]);

  // Follow rows written to the cache by reads this page didn't start (post-command refreshes).
  useEffect(() => {
    if (isSystemConnected && cachedDashboard) setDashboard(cachedDashboard);
  }, [cachedDashboard, isSystemConnected]);

  useEffect(() => {
    setColumnVisibility({});
  }, [systemName, systemType]);

  // The dashboard cache turns local packages off again for another system: follow it.
  useEffect(() => {
    setIncludeLocals(getDashboardIncludeLocals());
  }, [isSystemConnected, systemName, systemType]);

  const handleIncludeLocalsToggle = useCallback(() => {
    if (loading || isComparing) return;
    const next = !includeLocals;
    setIncludeLocals(next);
    setDashboardIncludeLocals(next);
    setPage(0);
    void loadDashboard();
  }, [includeLocals, isComparing, loadDashboard, loading]);

  const handleRefresh = useCallback(() => {
    if (isComparing) return;
    setPage(0);
    void loadDashboard(true);
  }, [isComparing, loadDashboard]);

  const handleCompare = useCallback(() => {
    if (loading || isComparing) return;
    void compareSystem();
  }, [compareSystem, isComparing, loading]);

  const closePackageActions = useCallback(() => {
    setSelectedPackage(null);
  }, []);

  useEffect(() => {
    setPage(0);
  }, [dirtyOnly, filter, updatesOnly]);

  const searchDirtyFilteredPackages = useMemo(() => (dashboard?.packages || []).filter(p => {
    if (filter && !p.name.toLowerCase().includes(filter.toLowerCase())) return false;
    if (dirtyOnly && !p.dirty) return false;
    return true;
  }), [dashboard?.packages, dirtyOnly, filter]);

  const filteredPackages = useMemo(() => searchDirtyFilteredPackages.filter(p => {
    if (updatesOnly && !hasUpdateAvailable(p)) return false;
    return true;
  }), [searchDirtyFilteredPackages, updatesOnly]);

  // trm-core returns installed packages newest-first by the backend's AS4 date/time.
  // Stable sorting by priority preserves that order within the update and remaining groups.
  const sortedPackages = useMemo(
    () => [...filteredPackages].sort(compareDashboardPackages),
    [filteredPackages],
  );

  const selectedComparisonSystems = useMemo(() => comparisonSystems.filter(system => (
    selectedComparisonDestinations.includes(system.destination)
  )), [comparisonSystems, selectedComparisonDestinations]);

  const comparisonLookups = useMemo(() => selectedComparisonSystems.map(system => ({
    destination: system.destination,
    versions: new Map(system.packages.map(comparisonPackage => [
      getComparisonPackageKey(comparisonPackage.name, comparisonPackage.registryName),
      comparisonPackage.version,
    ] as const)),
  })), [selectedComparisonSystems]);

  const showComparison = comparisonLookups.length > 0;
  const dashboardPackages = dashboard?.packages ?? [];
  const registryDefaultHidden = dashboardPackages.length > 0
    && dashboardPackages.every(p => p.registryName === dashboardPackages[0].registryName);
  const availableColumns = DASHBOARD_COLUMNS.filter(column => column.key !== 'compare' || showComparison);
  const selectedColumns = availableColumns.filter(column => (
    columnVisibility[column.key] ?? (column.key !== 'registry' || !registryDefaultHidden)
  ));
  const visibleColumns = selectedColumns.length > 0 ? selectedColumns : [availableColumns[0]];
  const isColumnVisible = (key: DashboardColumnKey): boolean => visibleColumns.some(column => column.key === key);
  const dashboardBusy = loading || isComparing;

  const pageCount = Math.max(1, Math.ceil(sortedPackages.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visiblePackages = sortedPackages.slice(
    safePage * pageSize,
    (safePage + 1) * pageSize,
  );
  const tableRegistryPending = loading || visiblePackages.some(p => !p.registryStatusChecked);
  const renderablePackages = tableRegistryPending ? [] : visiblePackages;

  useEffect(() => {
    if (tableRegistryPending || !restoreSearchFocusRef.current) return;
    restoreSearchFocusRef.current = false;
    searchInputRef.current?.focus();
  }, [tableRegistryPending]);

  useLayoutEffect(() => {
    const connectedDashboard = connectedDashboardRef.current;
    const dashboardTable = dashboardTableRef.current;
    if (!isSystemConnected || loading || !connectedDashboard || !dashboardTable) return;

    const updateFadeStart = (): void => {
      const dashboardTop = connectedDashboard.getBoundingClientRect().top;
      const tableTop = dashboardTable.getBoundingClientRect().top;
      connectedDashboard.style.setProperty(
        '--dashboard-table-fade-start',
        `${Math.max(0, tableTop - dashboardTop)}px`,
      );
    };

    const resizeObserver = new ResizeObserver(updateFadeStart);
    resizeObserver.observe(connectedDashboard);
    resizeObserver.observe(dashboardTable);
    updateFadeStart();

    return () => {
      resizeObserver.disconnect();
      connectedDashboard.style.removeProperty('--dashboard-table-fade-start');
    };
  }, [isSystemConnected, loading]);

  const openManifest = (p: DashboardPackage) => {
    const state = {
      packageName: p.name,
      registryName: p.registryName,
      manifest: p.manifest,
    };
    window.sessionStorage.setItem('trm:selected-manifest', JSON.stringify(state));
    closePackageActions();
    navigate('/manifest', { state });
  };

  const openDirtyEntries = (p: DashboardPackage) => {
    const state = {
      packageName: p.name
    };
    window.sessionStorage.setItem('trm:selected-dirty-package', JSON.stringify(state));
    closePackageActions();
    navigate('/dirty-entries', { state });
  };

  const openChangelog = (p: DashboardPackage) => {
    const state = {
      packageName: p.name,
      registryName: p.registryName,
    };
    window.sessionStorage.setItem('trm:selected-package-changelog', JSON.stringify(state));
    closePackageActions();
    navigate('/changelog', { state });
  };

  const openCompare = (p: DashboardPackage) => {
    if (!p.latestInRegistry) return;
    const state = {
      packageName: p.name,
      registryName: p.registryName,
      from: p.version,
      to: p.latestInRegistry,
    };
    window.sessionStorage.setItem(COMPARE_STATE_KEY, JSON.stringify(state));
    closePackageActions();
    navigate('/compare', { state });
  };

  const openUpdateCommand = (p: DashboardPackage) => {
    const state = {
      showBackButton: true,
      prefill: {
        package: p.name,
        version: p.latestAllowedVersion || p.latestInRegistry || 'latest',
      },
    };
    closePackageActions();
    navigate('/commands/update', { state });
  };

  const openBlockedUpdateWarning = (p: DashboardPackage) => {
    closePackageActions();
    setBlockedUpdatePackage(p);
  };

  const continueBlockedUpdate = (p: DashboardPackage) => {
    setBlockedUpdatePackage(null);
    navigate('/commands/update', {
      state: {
        showBackButton: true,
        prefill: { package: p.name },
      },
    });
  };

  const openPublishCommand = (p: DashboardPackage) => {
    const state = {
      showBackButton: true,
      prefill: {
        package: p.name,
        sapPackage: p.sapPackage,
      },
    };
    closePackageActions();
    navigate('/commands/publish', { state });
  };

  const isSelectedRegistry = (p: DashboardPackage): boolean => {
    if (!registryName || !p.registryName) return false;
    return p.registryName === registryName;
  };
  const openLockfileCommand = (p: DashboardPackage) => {
    const state = {
      showBackButton: true,
      prefill: {
        package: p.name,
      },
    };
    closePackageActions();
    navigate('/commands/lock', { state });
  };

  const openExportCommand = (p: DashboardPackage) => {
    const state = {
      showBackButton: true,
      prefill: {
        package: p.name,
        sapPackage: p.sapPackage,
      },
    };
    closePackageActions();
    navigate('/commands/pack', { state });
  };

  if (!isSystemConnected) {
    return (
      <div className="relative min-h-[calc(100vh-88px)] overflow-hidden">
        <img
          src={logonImageUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-fill blur-[1.5px] opacity-10"
          style={{
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 40%, rgba(0,0,0,0.9) 55%, rgba(0,0,0,0.25) 75%, transparent 100%)',
            maskImage: 'radial-gradient(ellipse at center, black 40%, rgba(0,0,0,0.9) 55%, rgba(0,0,0,0.25) 75%, transparent 100%)',
          }}
        />
        <div className="absolute inset-0 bg-background/10" />
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-md border border-border bg-card shadow-sm">
              <img src={sapIconUrl} alt="" className="block h-8 w-8 object-contain" />
            </div>
            <h2 className="text-xl font-semibold">Not connected</h2>
            <p className="mt-1 text-sm text-muted-foreground">Connect to an SAP system to view the dashboard.</p>
          </div>
        </div>
      </div>
    );
  }

  const METRICS = [
    { label: 'Total Packages', value: dashboard?.totalPackages, icon: Package, color: 'bg-primary/10 text-primary' },
    { label: 'Updates Available', value: dashboard?.packages?.filter(hasUpdateAvailable).length, icon: ArrowUp, color: 'bg-blue-100 text-blue-700' },
    { label: 'Blocked Updates', value: dashboard?.packages?.filter(hasBlockedUpdate).length, icon: ArrowUp, color: 'bg-red-100 text-red-700' },
    { label: 'Dirty Packages', value: dashboard?.dirtyPackages, icon: AlertTriangle, color: 'bg-orange-100 text-orange-700' },
  ];

  return (
    <div ref={connectedDashboardRef} className="relative flex h-full min-h-[420px] flex-col overflow-hidden">
      <img
        src={logonImageUrl}
        alt=""
        className="dashboard-connected-background pointer-events-none absolute inset-0 h-full w-full object-fill blur-[1.5px] opacity-10"
      />
      <div className="relative z-[1] flex min-h-0 flex-1 flex-col gap-5">
        <div className="flex shrink-0 items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Dashboard</h2>
            {systemName && <p className="text-sm text-muted-foreground">{systemName} ({systemType}){systemClient ? ` · Client ${systemClient}` : ''}</p>}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCompare} disabled={dashboardBusy} className="gap-2">
              {isComparing
                ? <RefreshCw size={14} className="animate-spin" />
                : <GitCompareArrows size={14} />}
              {isComparing ? 'Comparing...' : 'Compare system'}
            </Button>
            <Button variant="outline" size="sm" onClick={handleRefresh} disabled={dashboardBusy} className="gap-2">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>

        {loading ? (
          <DashboardSkeleton columns={visibleColumns} />
        ) : (
          <>

            <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {METRICS.map(m => (
                <div key={m.label} className="fiori-card flex items-center gap-3 rounded-md bg-card px-4 py-3">
                  <div className={`icon-container h-9 w-9 rounded-md ${m.color}`}>
                    <m.icon size={18} />
                  </div>
                  <div>
                    <div className="text-xl font-semibold tracking-tight">{m.value ?? '-'}</div>
                    <div className="text-xs font-medium text-muted-foreground">{m.label}</div>
                  </div>
                </div>
              ))}
            </div>

            <div ref={tableAreaRef} className="min-h-0 flex-1 overflow-auto">
              <div ref={setDashboardTableRef} className="fiori-card overflow-hidden rounded-md bg-card">
                <div className="border-b border-border bg-muted/20 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 max-w-xs">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        ref={searchInputRef}
                        type="text"
                        placeholder="Search packages..."
                        value={filter}
                        onChange={e => {
                          restoreSearchFocusRef.current = true;
                          setFilter(e.target.value);
                        }}
                        disabled={tableRegistryPending}
                        className="h-8 pl-8 text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      variant={dirtyOnly ? 'default' : 'outline'}
                      size="sm"
                      className="gap-1.5"
                      aria-pressed={dirtyOnly}
                      disabled={tableRegistryPending}
                      onClick={() => setDirtyOnly(value => !value)}
                    >
                      <AlertTriangle size={14} />
                      Dirty only
                    </Button>
                    <Button
                      type="button"
                      variant={updatesOnly ? 'default' : 'outline'}
                      size="sm"
                      className="gap-1.5"
                      aria-pressed={updatesOnly}
                      disabled={tableRegistryPending}
                      onClick={() => setUpdatesOnly(value => !value)}
                    >
                      <ArrowUp size={14} />
                      Updates available only
                    </Button>
                    <Button
                      type="button"
                      variant={includeLocals ? 'default' : 'outline'}
                      size="sm"
                      className="gap-1.5"
                      aria-pressed={includeLocals}
                      disabled={tableRegistryPending || isComparing}
                      title="Show packages installed from the local (file system) registry"
                      onClick={handleIncludeLocalsToggle}
                    >
                      <HardDrive size={14} />
                      Local packages
                    </Button>
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <Button type="button" variant="outline" size="icon-sm" className="ml-auto" aria-label="Choose visible columns" title="Columns">
                          <Columns3 size={16} />
                        </Button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          align="end"
                          sideOffset={4}
                          className="z-50 min-w-44 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
                        >
                          <DropdownMenu.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                            Show columns
                          </DropdownMenu.Label>
                          <DropdownMenu.Separator className="my-1 h-px bg-border" />
                          {availableColumns.map(column => (
                            <DropdownMenu.CheckboxItem
                              key={column.key}
                              checked={isColumnVisible(column.key)}
                              disabled={visibleColumns.length === 1 && isColumnVisible(column.key)}
                              onCheckedChange={checked => setColumnVisibility(current => ({ ...current, [column.key]: checked === true }))}
                              onSelect={event => event.preventDefault()}
                              className="relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-muted data-[disabled]:opacity-50"
                            >
                              <span className="absolute left-2 flex size-4 items-center justify-center">
                                <DropdownMenu.ItemIndicator>
                                  <Check size={14} />
                                </DropdownMenu.ItemIndicator>
                              </span>
                              {column.label}
                            </DropdownMenu.CheckboxItem>
                          ))}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                    {comparisonSystems.length > 0 && (
                      <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="gap-1.5"
                            disabled={dashboardBusy}
                            aria-label={`Choose comparison systems, ${selectedComparisonSystems.length} of ${comparisonSystems.length} selected`}
                          >
                            <GitCompareArrows size={14} />
                            Comparison systems
                            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[10px] leading-4 text-muted-foreground">
                              {selectedComparisonSystems.length}
                            </span>
                            <ChevronDown size={12} className="text-muted-foreground" />
                          </Button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            align="end"
                            sideOffset={4}
                            className="z-50 min-w-64 max-w-80 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
                          >
                            <DropdownMenu.Label className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                              Select systems to compare
                            </DropdownMenu.Label>
                            <DropdownMenu.Separator className="my-1 h-px bg-border" />
                            {comparisonSystems.map(comparisonSystem => (
                              <DropdownMenu.CheckboxItem
                                key={comparisonSystem.destination}
                                checked={selectedComparisonDestinations.includes(comparisonSystem.destination)}
                                onCheckedChange={checked => setSystemSelected(comparisonSystem.destination, checked === true)}
                                onSelect={event => event.preventDefault()}
                                className="relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-8 pr-2 text-sm outline-none focus:bg-muted"
                              >
                                <span className="absolute left-2 flex size-4 items-center justify-center">
                                  <DropdownMenu.ItemIndicator>
                                    <Check size={14} />
                                  </DropdownMenu.ItemIndicator>
                                </span>
                                <span className="max-w-64 truncate" title={comparisonSystem.destination}>
                                  {comparisonSystem.destination}
                                </span>
                              </DropdownMenu.CheckboxItem>
                            ))}
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    )}
                  </div>
                </div>
                {tableRegistryPending ? (
                  <DashboardTableSkeleton
                    rows={Math.min(pageSize, Math.max(1, visiblePackages.length || pageSize))}
                    columns={visibleColumns}
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className={`w-full border-collapse text-sm ${isColumnVisible('compare') && visibleColumns.length >= 5 ? 'min-w-[1080px]' : ''}`}>
                    <thead>
                      <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        {visibleColumns.map(column => (
                          <th key={column.key} className="px-3 py-2.5 text-left">{column.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody ref={tableBodyRef}>
                      {renderablePackages.map(p => (
                        <tr
                          key={`${p.registryName}\u0000${p.name}`}
                          className="cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/35"
                          onClick={() => setSelectedPackage(p)}
                          onKeyDown={event => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedPackage(p);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                        >
                          {isColumnVisible('package') && <td className="px-3 py-2.5 font-medium">
                            <div className="flex min-w-0 items-center gap-2">
                              {p.dirty && (
                                <AlertTriangle size={14} className="shrink-0 text-orange-500" />
                              )}
                              {hasUpdateAvailable(p) && (
                                <ArrowUp size={14} className="shrink-0 text-blue-600" />
                              )}
                              {hasBlockedUpdate(p) && (
                                <ArrowUp size={14} className="shrink-0 text-red-600" aria-label="Newer release blocked by dependant packages" />
                              )}
                              {hasDependencyConflict(p) && (
                                <Link2Off size={14} className="shrink-0 text-purple-600 dark:text-purple-400" aria-label="Installed release doesn't satisfy dependant packages" />
                              )}
                              <span className="truncate">{p.name}</span>
                            </div>
                          </td>}
                          {isColumnVisible('registry') && <td className="px-3 py-2.5 text-muted-foreground">{p.registryName || '-'}</td>}
                          {isColumnVisible('version') && <td className="px-3 py-2.5 text-muted-foreground">{p.version}</td>}
                          {isColumnVisible('compare') && (
                            <td className="min-w-56 px-3 py-2.5">
                              <div className="space-y-1">
                                {comparisonLookups.map(comparisonSystem => {
                                  const comparedVersion = comparisonSystem.versions.get(getComparisonPackageKey(p.name, p.registryName));
                                  return (
                                    <div
                                      key={comparisonSystem.destination}
                                      className={`whitespace-nowrap text-xs ${comparedVersion ? getComparedVersionClass(p.version, comparedVersion) : 'text-muted-foreground'}`}
                                      title={`${comparisonSystem.destination} ${comparedVersion || 'Not installed'}`}
                                    >
                                      <span className="font-medium">{comparisonSystem.destination}</span>{' '}
                                      <span>{comparedVersion || 'Not installed'}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          )}
                          {isColumnVisible('sapPackage') && <td className="px-3 py-2.5 text-muted-foreground">{p.sapPackage || '-'}</td>}
                          {isColumnVisible('transport') && <td className="px-3 py-2.5 text-muted-foreground">{p.installTransportRequest}</td>}
                        </tr>
                      ))}
                      {filteredPackages.length === 0 && (
                        <tr>
                          <td colSpan={visibleColumns.length} className="px-4 py-8 text-center text-sm text-muted-foreground">
                            No packages found
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {pageCount > 1 && (
                <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
                  <span className="text-xs text-muted-foreground">
                    {safePage * pageSize + 1}-{Math.min(filteredPackages.length, (safePage + 1) * pageSize)} of {filteredPackages.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safePage === 0 || tableRegistryPending}
                      onClick={() => setPage(value => Math.max(0, value - 1))}
                    >
                      Previous
                    </Button>
                    <span className="text-xs text-muted-foreground">Page {safePage + 1} of {pageCount}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safePage >= pageCount - 1 || tableRegistryPending}
                      onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <Dialog open={Boolean(selectedPackage)} onOpenChange={open => {
            if (!open) closePackageActions();
          }}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{selectedPackage?.name || 'Package'}</DialogTitle>
              </DialogHeader>
              {selectedPackage && (
                <div className="grid gap-2">
                  {selectedPackage.dirty && (
                    <Button
                      type="button"
                      variant="outline"
                      className="justify-start gap-2"
                      onClick={() => openDirtyEntries(selectedPackage)}
                    >
                      <AlertTriangle size={14} className="text-orange-500" />
                      View dirty entries
                    </Button>
                  )}
                  {hasDependencyConflict(selectedPackage) && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-w-0 justify-start gap-2 overflow-hidden"
                      onClick={() => {
                        const p = selectedPackage;
                        closePackageActions();
                        setConflictPackage(p);
                      }}
                    >
                      <Link2Off size={14} className="text-purple-600 dark:text-purple-400" />
                      <span className="min-w-0 truncate">
                        {`Dependency conflict (${selectedPackage.conflictingDependants?.length ?? 0} ${selectedPackage.conflictingDependants?.length === 1 ? 'package' : 'packages'})`}
                      </span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start gap-2"
                    onClick={() => openManifest(selectedPackage)}
                  >
                    <FileBox size={14} className="text-600" />
                    View Manifest
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start gap-2"
                    disabled={!isSelectedRegistry(selectedPackage)}
                    onClick={() => openPublishCommand(selectedPackage)}
                  >
                    <Rocket size={14} />
                    Publish new release
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-w-0 justify-start gap-2 overflow-hidden"
                    disabled={!selectedPackage.foundInRegistry || !isSelectedRegistry(selectedPackage)}
                    onClick={() => hasBlockedUpdate(selectedPackage)
                      ? openBlockedUpdateWarning(selectedPackage)
                      : openUpdateCommand(selectedPackage)}
                    title={hasBlockedUpdate(selectedPackage)
                      ? selectedPackage.blockingDependants?.map(dependant => `${dependant.name} (${dependant.range})`).join(', ') || 'Blocked by dependant packages'
                      : undefined}
                  >
                    <ArrowUp size={14} className={hasBlockedUpdate(selectedPackage) ? 'text-red-600' : hasUpdateAvailable(selectedPackage) ? 'text-blue-600' : 'text-600'} />
                    <span className="min-w-0 truncate">
                      {hasBlockedUpdate(selectedPackage)
                        ? `${selectedPackage.blockingDependants?.length ?? 0} blocking dependencies`
                        : selectedPackage.foundInRegistry && selectedPackage.latestInstalled
                        ? 'Overwrite'
                        : `Update (version ${selectedPackage.latestAllowedVersion || selectedPackage.latestInRegistry || 'latest'} available)`}
                    </span>
                  </Button>
                  {canCompareWithLatest(selectedPackage) && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-w-0 justify-start gap-2 overflow-hidden"
                      onClick={() => openCompare(selectedPackage)}
                    >
                      <GitCompare size={14} className="text-primary" />
                      <span className="min-w-0 truncate">
                        {`Compare with latest`}
                      </span>
                    </Button>
                  )}
                  {hasUpdateAvailable(selectedPackage) && (
                    <Button
                      type="button"
                      variant="outline"
                      className="justify-start gap-2"
                      onClick={() => openChangelog(selectedPackage)}
                    >
                      <Diff size={14} className="text-primary" />
                      Changelog
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start gap-2"
                    onClick={() => openLockfileCommand(selectedPackage)}
                  >
                    <Lock size={14} className="text-muted-foreground" />
                    Generate lockfile
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-start gap-2"
                    onClick={() => openExportCommand(selectedPackage)}
                  >
                    <FileDown size={14} className="text-muted-foreground" />
                    Export package
                  </Button>
                </div>
              )}
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(conflictPackage)} onOpenChange={open => {
            if (!open) setConflictPackage(null);
          }}>
            <DialogContent className="max-h-[calc(100vh-4rem)] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Link2Off size={16} className="shrink-0 text-purple-600 dark:text-purple-400" />
                  Dependency conflict
                </DialogTitle>
                <DialogDescription>
                  {`The installed release ${conflictPackage?.version ?? ''} of ${conflictPackage?.name ?? 'this package'} doesn't satisfy the version required by these installed packages:`}
                </DialogDescription>
              </DialogHeader>
              <ul className="max-h-[40vh] min-w-0 overflow-y-auto rounded-md border border-border text-sm">
                {(conflictPackage?.conflictingDependants ?? []).map(dependant => (
                  <li
                    key={`${dependant.name}@${dependant.range}`}
                    className="flex min-w-0 items-center justify-between gap-3 border-b border-border px-3 py-2 last:border-b-0"
                  >
                    <span className="min-w-0 truncate font-medium" title={dependant.name}>{dependant.name}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">requires {dependant.range}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">
                These packages may not work as expected. Install a release of {conflictPackage?.name ?? 'this package'} within
                the required range, or update the packages above to a release that accepts {conflictPackage?.version ?? 'it'}.
              </p>
              <DialogFooter>
                <Button variant="outline" autoFocus onClick={() => setConflictPackage(null)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={Boolean(blockedUpdatePackage)} onOpenChange={open => {
            if (!open) setBlockedUpdatePackage(null);
          }}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0 text-orange-500" />
                  Update blocked
                </DialogTitle>
                <DialogDescription>
                  {blockedUpdatePackage?.latestInRegistry
                    ? `Version ${blockedUpdatePackage.latestInRegistry} of ${blockedUpdatePackage.name} is not accepted by these installed packages:`
                    : `The newer release of ${blockedUpdatePackage?.name ?? 'this package'} is not accepted by these installed packages:`}
                </DialogDescription>
              </DialogHeader>
              {blockedUpdatePackage?.blockingDependants?.length ? (
                <ul className="max-h-[40vh] min-w-0 overflow-y-auto rounded-md border border-border text-sm">
                  {blockedUpdatePackage.blockingDependants.map(dependant => (
                    <li
                      key={`${dependant.name}@${dependant.range}`}
                      className="flex min-w-0 items-center justify-between gap-3 border-b border-border px-3 py-2 last:border-b-0"
                    >
                      <span className="min-w-0 truncate font-medium" title={dependant.name}>{dependant.name}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">requires {dependant.range}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">The dependant packages could not be determined.</p>
              )}
              <p className="text-sm text-muted-foreground">
                Continuing may break these packages.
              </p>
              <DialogFooter>
                <Button variant="outline" autoFocus onClick={() => setBlockedUpdatePackage(null)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => blockedUpdatePackage && continueBlockedUpdate(blockedUpdatePackage)}
                >
                  Continue anyway
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
      </div>
    </div>
  );
}
