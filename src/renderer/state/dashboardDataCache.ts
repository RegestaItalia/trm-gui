import type { DashboardData, DashboardDataOptions } from '../../shared/ipc-types';

let cachedDashboardData: DashboardData | null = null;
let dashboardDataInFlight: Promise<DashboardData> | null = null;
let dashboardCacheKey: string | null = null;
// Off by default and for every newly connected system: local (file system registry) packages are hidden.
let dashboardIncludeLocals = false;
const dashboardDataListeners = new Set<() => void>();

function notifyDashboardDataListeners(): void {
  dashboardDataListeners.forEach(listener => listener());
}

export function subscribeToDashboardData(listener: () => void): () => void {
  dashboardDataListeners.add(listener);
  return () => dashboardDataListeners.delete(listener);
}

export function getDashboardCacheKey(systemName?: string, systemType?: string): string {
  return `${systemName || ''}:${systemType || ''}`;
}

export function resetDashboardDataCache(): void {
  cachedDashboardData = null;
  dashboardDataInFlight = null;
  dashboardCacheKey = null;
  dashboardIncludeLocals = false;
  notifyDashboardDataListeners();
}

export function ensureDashboardDataCacheKey(cacheKey: string): void {
  if (dashboardCacheKey === cacheKey) return;
  cachedDashboardData = null;
  dashboardDataInFlight = null;
  dashboardCacheKey = cacheKey;
  dashboardIncludeLocals = false;
  notifyDashboardDataListeners();
}

export function getDashboardIncludeLocals(): boolean {
  return dashboardIncludeLocals;
}

/** Changing the choice drops the cached rows: the next dashboard request reads them again. */
export function setDashboardIncludeLocals(includeLocals: boolean): void {
  if (dashboardIncludeLocals === includeLocals) return;
  dashboardIncludeLocals = includeLocals;
  cachedDashboardData = null;
  dashboardDataInFlight = null;
  notifyDashboardDataListeners();
}

function getDashboardPackageKey(pkg: { name: string; registryName: string }): string {
  return `${pkg.registryName}\u0000${pkg.name}`;
}

export function getCachedDashboardData(): DashboardData | null {
  return cachedDashboardData;
}

/** A full dashboard read (load or refresh) is running: its result will land in the cache. */
export function isDashboardDataRequestInFlight(): boolean {
  return Boolean(dashboardDataInFlight);
}

export function setCachedDashboardData(data: DashboardData): void {
  cachedDashboardData = data;
  notifyDashboardDataListeners();
}

function mergeDashboardData(data: DashboardData): DashboardData {
  if (!cachedDashboardData?.packages || !data.packages) return data;

  const incomingByKey = new Map(data.packages.map(pkg => [getDashboardPackageKey(pkg), pkg]));
  return {
    ...data,
    packages: cachedDashboardData.packages.map(pkg => incomingByKey.get(getDashboardPackageKey(pkg)) || pkg),
  };
}

export function requestDashboardData(optionsOrRefresh: DashboardDataOptions | boolean = {}): Promise<DashboardData> {
  const options: DashboardDataOptions = {
    ...(typeof optionsOrRefresh === 'boolean' ? { refresh: optionsOrRefresh } : optionsOrRefresh),
    includeLocals: dashboardIncludeLocals,
  };
  const isFullDashboardRequest = !options.registryPackageNames?.length;

  if (dashboardDataInFlight && isFullDashboardRequest && !options.refresh) {
    return dashboardDataInFlight;
  }

  if (options.refresh && isFullDashboardRequest) {
    cachedDashboardData = null;
    notifyDashboardDataListeners();
  }

  const previousRequest = options.refresh && isFullDashboardRequest
    ? dashboardDataInFlight
    : null;
  const request = (previousRequest
    ? previousRequest.catch(() => undefined).then(() => window.electronAPI.getDashboardData(options))
    : window.electronAPI.getDashboardData(options))
    .then(data => {
      // Rows read before the local packages choice changed must not replace the newer ones.
      if (options.includeLocals !== dashboardIncludeLocals) return data;
      const nextData = options.refresh ? data : mergeDashboardData(data);
      cachedDashboardData = nextData;
      notifyDashboardDataListeners();
      return nextData;
    })
    .finally(() => {
      if (dashboardDataInFlight === request) {
        dashboardDataInFlight = null;
      }
    });
  if (isFullDashboardRequest) {
    dashboardDataInFlight = request;
  }
  return request;
}
