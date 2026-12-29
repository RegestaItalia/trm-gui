import type { IpcMain, BrowserWindow } from 'electron';
import { IPC_CHANNELS, type CompareDashboardSystemResponse, type DashboardDataOptions, type PackageChangelogPayload, type PackageDiffData, type PackageDiffPayload, type PackageDirtyEntriesPayload } from '../../shared/ipc-types';
import { getTrmWorkerHost } from '../trm/TrmWorkerHost';
import { GuiLogger } from '../trm/GuiLogger';
import { setGuiLogger } from '../trm/state';
import { Logger as CommonsLogger } from 'trm-commons';
import type { DashboardData } from '../../shared/ipc-types';

let dashboardDataInFlight: Promise<DashboardData> | null = null;
const changelogRequestsInFlight = new Map<string, Promise<string>>();

function isDashboardDataReadInFlight(): boolean {
  return Boolean(dashboardDataInFlight);
}

async function runDashboardDataRead(factory: () => Promise<DashboardData>, refresh: boolean, coalesce: boolean): Promise<DashboardData> {
  if (dashboardDataInFlight) {
    if (!refresh && coalesce) return dashboardDataInFlight;
    await dashboardDataInFlight.catch(() => undefined);
  }

  const readPromise = factory();
  dashboardDataInFlight = readPromise;
  try {
    return await readPromise;
  } finally {
    if (dashboardDataInFlight === readPromise) {
      dashboardDataInFlight = null;
    }
  }
}

function getChangelogRequestKey(payload: PackageChangelogPayload): string {
  return `${payload.registryName}\u0000${payload.packageName}`;
}

function getChangelog(payload: PackageChangelogPayload): Promise<string> {
  const key = getChangelogRequestKey(payload);
  const existingRequest = changelogRequestsInFlight.get(key);
  if (existingRequest) return existingRequest;

  const request = getTrmWorkerHost().changelog(payload);
  changelogRequestsInFlight.set(key, request);
  void request.then(
    () => {
      if (changelogRequestsInFlight.get(key) === request) changelogRequestsInFlight.delete(key);
    },
    () => {
      if (changelogRequestsInFlight.get(key) === request) changelogRequestsInFlight.delete(key);
    },
  );
  return request;
}

export function registerDashboardHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null
): void {
  ipcMain.handle(IPC_CHANNELS.GET_DASHBOARD_DATA, async (_event, payload?: DashboardDataOptions) => {
    const refresh = Boolean(payload?.refresh);
    const coalesce = !payload?.registryPackageNames?.length;
    const win = getWindow();

    if (coalesce && !refresh && isDashboardDataReadInFlight()) {
      try {
        return await runDashboardDataRead(
          () => getTrmWorkerHost().getDashboardData({ refresh: false }),
          false,
          true,
        );
      } catch (err: unknown) {
        return {
          connected: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    if (win) {
      const logger = new GuiLogger(win, false);
      const logFileSession = logger.startFileSession();
      setGuiLogger(logger);
      CommonsLogger.logger = logger;

      try {
        const data = await runDashboardDataRead(
          () => getTrmWorkerHost().getDashboardData(payload, win, logger),
          refresh,
          coalesce,
        );
        return {
          ...data,
          logSessionId: logFileSession.sessionId,
          logFilePath: logFileSession.filePath,
        };
      } catch (err: unknown) {
        const error = err instanceof Error ? err.message : String(err);
        CommonsLogger.error(error);
        return {
          connected: false,
          error,
          logSessionId: logFileSession.sessionId,
          logFilePath: logFileSession.filePath,
        };
      } finally {
        logger.endFileSession();
      }
    }

    try {
      return await runDashboardDataRead(
        () => getTrmWorkerHost().getDashboardData(payload),
        refresh,
        coalesce,
      );
    } catch (err: unknown) {
      return {
        connected: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.handle(IPC_CHANNELS.COMPARE_DASHBOARD_SYSTEM, async (): Promise<CompareDashboardSystemResponse> => {
    const win = getWindow();
    if (!win) return { success: false, error: 'No window available' };

    if (dashboardDataInFlight) {
      await dashboardDataInFlight.catch(() => undefined);
    }

    const logger = new GuiLogger(win, false);
    const logFileSession = logger.startFileSession();
    setGuiLogger(logger);
    CommonsLogger.logger = logger;

    try {
      const result = await getTrmWorkerHost().compareDashboardSystem(win, logger);
      return {
        ...result,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      CommonsLogger.error(error);
      return {
        success: false,
        error,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } finally {
      logger.endFileSession();
    }
  });

  ipcMain.handle(IPC_CHANNELS.GET_PACKAGE_DIRTY_ENTRIES, async (_event, payload: PackageDirtyEntriesPayload) => {
    const win = getWindow();
    if (!win) {
      return {
        success: false,
        packageName: payload?.packageName || '',
        entries: [],
        error: 'Application window is not available.',
      };
    }

    const logger = new GuiLogger(win, false);
    const logFileSession = logger.startFileSession();
    setGuiLogger(logger);
    CommonsLogger.logger = logger;

    try {
      const data = await getTrmWorkerHost().getPackageDirtyEntries(payload, win, logger);
      return {
        ...data,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } catch (err: unknown) {
      return {
        success: false,
        packageName: payload?.packageName || '',
        entries: [],
        error: err instanceof Error ? err.message : String(err),
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } finally {
      logger.endFileSession();
    }
  });

  ipcMain.handle(IPC_CHANNELS.GET_PACKAGE_DIFF, async (_event, payload: PackageDiffPayload): Promise<PackageDiffData> => {
    const base = { packageName: payload?.packageName || '', from: payload?.from || '', to: payload?.to || '' };
    const win = getWindow();
    if (!win) {
      return { ...base, success: false, error: 'Application window is not available.' };
    }

    const logger = new GuiLogger(win, false);
    const logFileSession = logger.startFileSession();
    setGuiLogger(logger);
    CommonsLogger.logger = logger;

    try {
      const data = await getTrmWorkerHost().getPackageDiff(payload, win, logger);
      return {
        ...data,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } catch (err: unknown) {
      return {
        ...base,
        success: false,
        error: err instanceof Error ? err.message : String(err),
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    } finally {
      logger.endFileSession();
    }
  });

  ipcMain.on(IPC_CHANNELS.CANCEL_PACKAGE_DIFF, (_event, payload: PackageDiffPayload) => {
    void getTrmWorkerHost().cancelPackageDiff(payload).catch(() => undefined);
  });

  ipcMain.handle(IPC_CHANNELS.GET_PACKAGE_CHANGELOG, async (_event, payload: PackageChangelogPayload) => {
    return getChangelog(payload);
  });
}
