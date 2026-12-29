import type { IpcMain, BrowserWindow } from 'electron';
import { Logger as CommonsLogger } from 'trm-commons';
import {
  IPC_CHANNELS,
  type RegistryContentData,
  type RegistryManifestData,
  type RegistryNamespaceData,
  type RegistryNavigationResult,
  type RegistryPackageInfoData,
  type RegistryPackagePayload,
  type RegistryLicenseData,
  type RegistryReadmeData,
  type RegistrySearchData,
  type RegistrySearchPayload,
} from '../../shared/ipc-types';
import { getTrmWorkerHost } from '../trm/TrmWorkerHost';
import { GuiLogger } from '../trm/GuiLogger';
import { setGuiLogger } from '../trm/state';

/**
 * Registry navigation reads are worker primitive actions: each one runs in TrmNodeWorker with its own
 * GuiLogger and file-backed log session. The worker emits the action messages; nothing is logged here.
 */
async function runRegistryPrimitive<T>(
  getWindow: () => BrowserWindow | null,
  run: (window: BrowserWindow, logger: GuiLogger) => Promise<RegistryNavigationResult<T>>,
): Promise<RegistryNavigationResult<T>> {
  const win = getWindow();
  if (!win) {
    return { status: 'error', message: 'Application window is not available.' };
  }

  const logger = new GuiLogger(win, false);
  const logFileSession = logger.startFileSession();
  setGuiLogger(logger);
  CommonsLogger.logger = logger;

  try {
    const result = await run(win, logger);
    return {
      ...result,
      logSessionId: logFileSession.sessionId,
      logFilePath: logFileSession.filePath,
    };
  } catch (err: unknown) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : String(err),
      logSessionId: logFileSession.sessionId,
      logFilePath: logFileSession.filePath,
    };
  } finally {
    logger.endFileSession();
  }
}

export function registerRegistryHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  ipcMain.handle(IPC_CHANNELS.REGISTRY_SEARCH, (_event, payload: RegistrySearchPayload) =>
    runRegistryPrimitive<RegistrySearchData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registrySearch(payload ?? {}, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_PACKAGE_INFO, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryPackageInfoData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryPackageInfo(payload, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_README, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryReadmeData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryReadme(payload, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_LICENSE, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryLicenseData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryLicense(payload, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_MANIFEST, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryManifestData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryManifest(payload, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_NAMESPACE, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryNamespaceData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryNamespace(payload, win, logger)));

  ipcMain.handle(IPC_CHANNELS.REGISTRY_CONTENT, (_event, payload: RegistryPackagePayload) =>
    runRegistryPrimitive<RegistryContentData>(getWindow, (win, logger) =>
      getTrmWorkerHost().registryContent(payload, win, logger)));
}
