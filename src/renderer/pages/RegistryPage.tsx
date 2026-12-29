import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CloudCog, Library, Lock, PackageSearch, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useConnection } from '../state/ConnectionContext';
import { useLogger } from '../state/LoggerContext';
import type {
  RegistryMaintainerData,
  RegistryNavigationResult,
  RegistrySearchData,
  RegistrySearchPayload,
  RegistrySearchSort,
} from '../../shared/ipc-types';

const PAGE_LIMIT = 25;
const SEARCH_DEBOUNCE_MS = 400;
const SORT_OPTIONS: Array<{ value: RegistrySearchSort; label: string }> = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'name', label: 'Name' },
  { value: 'updated', label: 'Recently updated' },
];
const COLUMNS = ['Package', 'Version', 'Maintainers', 'Released'];

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; result: RegistryNavigationResult<RegistrySearchData> };

// Without search criteria the page asks the registry once (per registry and user) for its default
// list, e.g. popular packages; a registry that rejects the empty call keeps the "Enter a search term" prompt.
const defaultListCache = new Map<string, Promise<RegistrySearchData | null>>();

function loadDefaultList(key: string, onLogged: (result: RegistryNavigationResult<RegistrySearchData>) => void): Promise<RegistrySearchData | null> {
  let pending = defaultListCache.get(key);
  if (!pending) {
    pending = window.electronAPI.registrySearch({ page: 1, limit: PAGE_LIMIT })
      .then(result => {
        onLogged(result);
        return result.status === 'ok' && result.data.results.length > 0 ? result.data : null;
      })
      .catch(() => null);
    defaultListCache.set(key, pending);
  }
  return pending;
}

function splitList(value: string | null): string[] {
  return (value ?? '').split(',').map(item => item.trim()).filter(Boolean);
}

function readSort(value: string | null): RegistrySearchSort {
  return SORT_OPTIONS.some(option => option.value === value) ? value as RegistrySearchSort : 'relevance';
}

function readPage(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

/** Route path of a package page; scoped names (`@org/name`) keep their `/`. */
export function registryPackagePath(name: string, version?: string): string {
  const path = `/registry/package/${name.split('/').map(encodeURIComponent).join('/')}`;
  return version ? `${path}?version=${encodeURIComponent(version)}` : path;
}

export function formatRegistryDate(value: string | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

export function formatMaintainers(maintainers: RegistryMaintainerData[]): string {
  return maintainers.map(maintainer => maintainer.type === 'organization' ? `@${maintainer.name}` : maintainer.name).join(', ');
}

/** Centered state inside a scrolling area: centers while it fits, scrolls once it doesn't. */
export function RegistryStateMessage({
  icon,
  title,
  children,
  tone = 'default',
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  tone?: 'default' | 'error';
}): JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 overflow-auto">
      <div className="m-auto flex max-w-md flex-col items-center px-4 py-8 text-center">
        <div className={`mb-4 flex size-14 items-center justify-center rounded-md border bg-card shadow-sm ${tone === 'error' ? 'border-destructive/30 text-destructive' : 'border-border text-primary'}`}>
          {icon}
        </div>
        <h3 className="text-lg font-semibold">{title}</h3>
        {children ? <div className="mt-1 text-sm text-muted-foreground">{children}</div> : null}
      </div>
    </div>
  );
}

/** Shown while no registry is connected: starts the same connect flow as the sidebar. */
export function RegistryConnectPrompt(): JSX.Element {
  const { isRegistryConnecting, isRegistryAuthenticating, isSystemConnecting, connectRegistry } = useConnection();
  const busy = isRegistryConnecting || isRegistryAuthenticating || isSystemConnecting;
  return (
    <RegistryStateMessage icon={<CloudCog size={26} />} title="No registry connected">
      <p>Connect to a registry to browse its packages.</p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void connectRegistry()}>
          {isRegistryConnecting ? <RefreshCw size={14} className="animate-spin" /> : <CloudCog size={14} />}
          {isRegistryConnecting ? 'Connecting...' : 'Connect to registry'}
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link to="/registries">Manage registries</Link>
        </Button>
      </div>
    </RegistryStateMessage>
  );
}

function ResultsSkeleton(): JSX.Element {
  return (
    <>
      {Array.from({ length: 8 }).map((_, rowIndex) => (
        <tr key={rowIndex} className="border-b border-border/60 last:border-b-0">
          <td className="px-3 py-3">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="mt-2 h-3 w-72" />
          </td>
          <td className="px-3 py-3"><Skeleton className="h-4 w-14" /></td>
          <td className="px-3 py-3"><Skeleton className="h-4 w-28" /></td>
          <td className="px-3 py-3"><Skeleton className="h-4 w-20" /></td>
        </tr>
      ))}
    </>
  );
}

export function RegistryPage(): JSX.Element {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { recordDetachedSession } = useLogger();
  const {
    isRegistryConnected,
    registryName,
    registryUser,
  } = useConnection();

  const query = searchParams.get('q') ?? '';
  const keywordsParam = searchParams.get('keywords') ?? '';
  const maintainersParam = searchParams.get('maintainers') ?? '';
  const organizationsParam = searchParams.get('organizations') ?? '';
  const sort = readSort(searchParams.get('sort'));
  const page = readPage(searchParams.get('page'));
  const hasFilters = Boolean(keywordsParam || maintainersParam || organizationsParam);
  const hasCriteria = Boolean(query.trim() || splitList(keywordsParam).length || splitList(maintainersParam).length || splitList(organizationsParam).length);

  const [draftQuery, setDraftQuery] = useState(query);
  const [draftKeywords, setDraftKeywords] = useState(keywordsParam);
  const [draftMaintainers, setDraftMaintainers] = useState(maintainersParam);
  const [draftOrganizations, setDraftOrganizations] = useState(organizationsParam);
  const [filtersOpen, setFiltersOpen] = useState(hasFilters);
  const [searchState, setSearchState] = useState<SearchState>({ kind: 'idle' });
  const defaultListKey = `${registryName ?? ''}\u0000${registryUser ?? ''}`;
  const [defaultList, setDefaultList] = useState<{ key: string; data: RegistrySearchData | null } | undefined>();
  const [reloadToken, setReloadToken] = useState(0);
  const requestIdRef = useRef(0);
  const resultsScrollRef = useRef<HTMLDivElement | null>(null);

  // the URL is the source of truth (it survives navigating to a package and back): follow it
  // (a draft that only differs by surrounding spaces is kept, so typing isn't interrupted)
  useEffect(() => { setDraftQuery(draft => draft.trim() === query ? draft : query); }, [query]);
  useEffect(() => { setDraftKeywords(draft => draft.trim() === keywordsParam ? draft : keywordsParam); }, [keywordsParam]);
  useEffect(() => { setDraftMaintainers(draft => draft.trim() === maintainersParam ? draft : maintainersParam); }, [maintainersParam]);
  useEffect(() => { setDraftOrganizations(draft => draft.trim() === organizationsParam ? draft : organizationsParam); }, [organizationsParam]);

  const applyDrafts = useCallback((drafts: { q: string; keywords: string; maintainers: string; organizations: string }) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      const set = (key: string, value: string): void => {
        if (value.trim()) next.set(key, value.trim());
        else next.delete(key);
      };
      set('q', drafts.q);
      set('keywords', drafts.keywords);
      set('maintainers', drafts.maintainers);
      set('organizations', drafts.organizations);
      next.delete('page');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  // debounce typing into the URL
  useEffect(() => {
    const unchanged = draftQuery.trim() === query
      && draftKeywords.trim() === keywordsParam
      && draftMaintainers.trim() === maintainersParam
      && draftOrganizations.trim() === organizationsParam;
    if (unchanged) return undefined;
    const timeout = window.setTimeout(() => {
      applyDrafts({ q: draftQuery, keywords: draftKeywords, maintainers: draftMaintainers, organizations: draftOrganizations });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, [applyDrafts, draftKeywords, draftMaintainers, draftOrganizations, draftQuery, keywordsParam, maintainersParam, organizationsParam, query]);

  const request = useMemo<RegistrySearchPayload>(() => ({
    q: query.trim() || undefined,
    keywords: splitList(keywordsParam),
    maintainers: splitList(maintainersParam),
    organizations: splitList(organizationsParam),
    sort,
    page,
    limit: PAGE_LIMIT,
  }), [keywordsParam, maintainersParam, organizationsParam, page, query, sort]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (!isRegistryConnected || !hasCriteria) {
      setSearchState({ kind: 'idle' });
      return;
    }
    setSearchState({ kind: 'loading' });
    void window.electronAPI.registrySearch(request)
      .catch((err: unknown): RegistryNavigationResult<RegistrySearchData> => ({
        status: 'error',
        message: err instanceof Error ? err.message : String(err),
      }))
      .then(result => {
        if (result.logSessionId || result.logFilePath) {
          recordDetachedSession('Search Registry', {
            logSessionId: result.logSessionId,
            logFilePath: result.logFilePath,
          }, result.status === 'error' ? 'error' : 'completed');
        }
        if (requestId !== requestIdRef.current) return;
        setSearchState({ kind: 'done', result });
        resultsScrollRef.current?.scrollTo({ top: 0 });
      });
  }, [hasCriteria, isRegistryConnected, recordDetachedSession, registryName, registryUser, reloadToken, request]);

  useEffect(() => {
    if (!isRegistryConnected || hasCriteria) return undefined;
    if (defaultList?.key === defaultListKey) return undefined;
    let cancelled = false;
    void loadDefaultList(defaultListKey, result => {
      // a failing empty call stays silent, like the prompt shown before
      if (result.status === 'ok' && (result.logSessionId || result.logFilePath)) {
        recordDetachedSession('Search Registry', {
          logSessionId: result.logSessionId,
          logFilePath: result.logFilePath,
        }, 'completed');
      }
    }).then(data => {
      if (!cancelled) setDefaultList({ key: defaultListKey, data });
    });
    return () => { cancelled = true; };
  }, [defaultList?.key, defaultListKey, hasCriteria, isRegistryConnected, recordDetachedSession]);

  const setParam = useCallback((key: string, value: string | undefined) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      // a new sort starts from the first page
      if (key !== 'page') next.delete('page');
      return next;
    }, { replace: key !== 'page' });
  }, [setSearchParams]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const unchanged = draftQuery.trim() === query
      && draftKeywords.trim() === keywordsParam
      && draftMaintainers.trim() === maintainersParam
      && draftOrganizations.trim() === organizationsParam;
    // a new search runs when the URL changes; submitting the same search runs it again
    if (unchanged) setReloadToken(token => token + 1);
    else applyDrafts({ q: draftQuery, keywords: draftKeywords, maintainers: draftMaintainers, organizations: draftOrganizations });
  };

  const result = searchState.kind === 'done' ? searchState.result : undefined;
  const searchData = result?.status === 'ok' ? result.data : undefined;
  const totalPages = searchData ? Math.max(1, Math.ceil(searchData.total / (searchData.limit || PAGE_LIMIT))) : 1;

  const renderResults = (data: RegistrySearchData | undefined, loading: boolean, footer: ReactNode): JSX.Element => (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-card">
      <div ref={resultsScrollRef} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead className="sticky top-0 z-[1] bg-card">
            <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {COLUMNS.map(column => (
                <th key={column} className="px-3 py-2.5 text-left whitespace-nowrap">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading || !data ? <ResultsSkeleton /> : data.results.map(item => (
              <tr
                key={item.name}
                className="cursor-pointer border-b border-border/60 align-top transition-colors last:border-b-0 hover:bg-muted/35"
                onClick={() => navigate(registryPackagePath(item.name))}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    navigate(registryPackagePath(item.name));
                  }
                }}
                role="link"
                tabIndex={0}
              >
                <td className="px-3 py-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{item.name}</span>
                    {item.private ? (
                      <Badge variant="outline" className="gap-1">
                        <Lock />
                        Private
                      </Badge>
                    ) : null}
                  </div>
                  {item.description ? (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap text-muted-foreground">{item.version}</td>
                <td className="px-3 py-2.5 text-muted-foreground">{formatMaintainers(item.maintainers) || '-'}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{formatRegistryDate(item.releaseDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
        {footer}
      </div>
    </div>
  );

  const renderBody = (): JSX.Element => {
    if (!isRegistryConnected) {
      return <RegistryConnectPrompt />;
    }
    if (!hasCriteria) {
      const defaultData = defaultList?.key === defaultListKey ? defaultList.data : undefined;
      if (defaultList?.key !== defaultListKey) {
        return renderResults(undefined, true, <span className="text-xs text-muted-foreground">Loading...</span>);
      }
      if (defaultData) {
        return renderResults(defaultData, false, (
          <span className="text-xs text-muted-foreground">Popular packages · search or filter to find more</span>
        ));
      }
      return (
        <RegistryStateMessage icon={<PackageSearch size={26} />} title="Enter a search term">
          Search packages by name or description, or filter by keyword, maintainer or organization.
        </RegistryStateMessage>
      );
    }
    if (result?.status === 'unsupported') {
      return (
        <RegistryStateMessage icon={<Library size={26} />} title="This registry doesn't support browsing">
          {registryName ? `"${registryName}" doesn't implement package search.` : 'The registry doesn\'t implement package search.'}
        </RegistryStateMessage>
      );
    }
    if (result?.status === 'error' || result?.status === 'notFound') {
      return (
        <RegistryStateMessage icon={<AlertTriangle size={26} />} title="Search failed" tone="error">
          <p className="break-words">{result.status === 'error' ? result.message : 'The registry did not find the requested resource.'}</p>
          <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => setReloadToken(token => token + 1)}>
            <RefreshCw size={14} />
            Retry
          </Button>
        </RegistryStateMessage>
      );
    }
    if (searchData && searchData.results.length === 0) {
      return (
        <RegistryStateMessage icon={<PackageSearch size={26} />} title="No packages found">
          Try a different search term or remove some filters.
        </RegistryStateMessage>
      );
    }

    const loading = searchState.kind !== 'done';
    return renderResults(searchData, loading, (
      <>
        <span className="text-xs text-muted-foreground">
          {searchData ? `${searchData.total} package${searchData.total === 1 ? '' : 's'}` : 'Searching...'}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || page <= 1}
            onClick={() => setParam('page', page - 1 > 1 ? String(page - 1) : undefined)}
          >
            Previous
          </Button>
          <span className="text-xs whitespace-nowrap text-muted-foreground">Page {page} of {searchData ? totalPages : '…'}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || !searchData || page >= totalPages}
            onClick={() => setParam('page', String(page + 1))}
          >
            Next
          </Button>
        </div>
      </>
    ));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">Registry</h2>
          <p className="truncate text-sm text-muted-foreground">
            {isRegistryConnected && registryName ? `Browse packages published to "${registryName}"` : 'Browse registry packages'}
          </p>
        </div>
      </div>

      {isRegistryConnected ? (
        <form onSubmit={handleSubmit} className="flex shrink-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Search packages..."
                aria-label="Search packages"
                value={draftQuery}
                onChange={event => setDraftQuery(event.target.value)}
                className="pl-8"
              />
            </div>
            <Select value={sort} onValueChange={value => setParam('sort', value === 'relevance' ? undefined : value)}>
              <SelectTrigger className="w-44" aria-label="Sort by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant={filtersOpen ? 'secondary' : 'outline'}
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen(open => !open)}
            >
              <SlidersHorizontal size={14} />
              Filters{hasFilters ? ' •' : ''}
            </Button>
            <Button type="submit">
              <Search size={14} />
              Search
            </Button>
          </div>
          {filtersOpen ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input
                placeholder="Keywords (comma separated)"
                aria-label="Keywords"
                value={draftKeywords}
                onChange={event => setDraftKeywords(event.target.value)}
              />
              <Input
                placeholder="Maintainers (comma separated)"
                aria-label="Maintainers"
                value={draftMaintainers}
                onChange={event => setDraftMaintainers(event.target.value)}
              />
              <Input
                placeholder="Organizations (comma separated)"
                aria-label="Organizations"
                value={draftOrganizations}
                onChange={event => setDraftOrganizations(event.target.value)}
              />
            </div>
          ) : null}
        </form>
      ) : null}

      <div className="flex min-h-[260px] flex-1 flex-col">
        {renderBody()}
      </div>
    </div>
  );
}
