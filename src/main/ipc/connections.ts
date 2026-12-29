import type { IpcMain, BrowserWindow } from 'electron';
import { dialog } from 'electron';
import { statSync, writeFileSync } from 'fs';
import path from 'path';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import type { PickFileOptions } from '../../shared/ipc-types';
import * as Commons from "trm-commons";
import { GuiLogger } from '../trm/GuiLogger';
import { setGuiLogger } from '../trm/state';
import { getTrmWorkerHost } from '../trm/TrmWorkerHost';

function startConnectionLogSession(browserWindow: BrowserWindow): { logger: GuiLogger; sessionId: string; filePath: string } {
  const logger = new GuiLogger(browserWindow, false);
  const fileSession = logger.startFileSession();
  setGuiLogger(logger);
  Commons.Logger.logger = logger;
  return { logger, sessionId: fileSession.sessionId, filePath: fileSession.filePath };
}

function finishConnectionLogSession(
  logger: GuiLogger,
): void {
  logger.endFileSession();
}

export function registerConnectionHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null
): void {
  getTrmWorkerHost().setSystemConnectionLostHandler(() => {
    const message = 'Connection to SAP timeout. You are being disconnected.';
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.SYSTEM_CONNECTION_LOST);
      void dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Connection timeout',
        message,
        buttons: ['OK'],
        defaultId: 0,
        noLink: true,
      });
      return;
    }

    void dialog.showMessageBox({
      type: 'warning',
      title: 'Connection timeout',
      message,
      buttons: ['OK'],
      defaultId: 0,
      noLink: true,
    });
  });

  ipcMain.handle(IPC_CHANNELS.GET_REGISTRY_ALIAS_COUNT, async () => {
    return getTrmWorkerHost().getRegistryAliasCount();
  });

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, async () => {
    return getTrmWorkerHost().getSettings();
  });

  ipcMain.handle(IPC_CHANNELS.SET_SETTING, async (_event, payload: { key: string; value: string }) => {
    await getTrmWorkerHost().setSetting(payload.key, payload.value);
  });

  ipcMain.handle(IPC_CHANNELS.GET_SYSTEM_ALIASES, async () => {
    return getTrmWorkerHost().getSystemAliases();
  });

  ipcMain.handle(IPC_CHANNELS.GET_REGISTRY_ALIASES, async () => {
    return getTrmWorkerHost().getRegistryAliases();
  });

  ipcMain.handle(IPC_CHANNELS.PICK_FILE, async (_event, payload?: PickFileOptions) => {
    const win = getWindow();
    const extensions = payload?.extensions?.map(extension => extension.replace(/^\./, '')).filter(Boolean);
    const isOutputPicker = payload?.pickerType === 'output';
    const isSavePicker = payload?.pickerType === 'save';
    if (isSavePicker) {
      const options: Electron.SaveDialogOptions = {
        defaultPath: payload?.defaultName,
        filters: extensions?.length
          ? [{ name: `${extensions.map(extension => `*.${extension}`).join(', ')} files`, extensions }]
          : undefined,
      };
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);
      return {
        canceled: result.canceled,
        filePath: result.filePath,
      };
    }

    const options: Electron.OpenDialogOptions = {
      properties: [isOutputPicker ? 'openDirectory' : 'openFile'],
      filters: !isOutputPicker && extensions?.length
        ? [{ name: `${extensions.map(extension => `*.${extension}`).join(', ')} files`, extensions }]
        : undefined,
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const selectedPath = result.filePaths[0];
    return {
      canceled: result.canceled,
      filePath: isOutputPicker && selectedPath && payload?.defaultName
        ? path.join(selectedPath, payload.defaultName)
        : selectedPath,
    };
  });

  ipcMain.handle(IPC_CHANNELS.FILE_EXISTS, async (_event, filePath: string) => {
    try {
      return statSync(filePath).isFile();
    } catch {
      return false;
    }
  });

  ipcMain.handle(IPC_CHANNELS.WRITE_TEXT_FILE, async (_event, payload?: { filePath?: string; content?: string }) => {
    try {
      if (!payload?.filePath) throw new Error('File path is required.');
      writeFileSync(payload.filePath, payload.content || '', 'utf8');
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.CONNECT_SYSTEM,
    async (_event, payload?: { alias?: string }) => {
      const win = getWindow();
      if (!win) return { success: false, error: 'No window available' };
      const logSession = startConnectionLogSession(win);
      try {
        const result = await getTrmWorkerHost().connectSystem(win, logSession.logger, payload?.alias);
        finishConnectionLogSession(logSession.logger);
        return {
          ...result,
          logSessionId: logSession.sessionId,
          logFilePath: logSession.filePath,
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        Commons.Logger.error(msg);
        finishConnectionLogSession(logSession.logger);
        return { success: false, error: msg, logSessionId: logSession.sessionId, logFilePath: logSession.filePath };
      }
    }
  );

  ipcMain.on(IPC_CHANNELS.DISCONNECT_SYSTEM, async () => {
    await getTrmWorkerHost().disconnectSystem();
  });

  ipcMain.handle(
    IPC_CHANNELS.CONNECT_REGISTRY,
    async (_event, payload?: { alias?: string }) => {
      const win = getWindow();
      if (!win) return { success: false, error: 'No window available' };
      const logSession = startConnectionLogSession(win);
      try {
        const result = await getTrmWorkerHost().connectRegistry(win, logSession.logger, payload?.alias);
        finishConnectionLogSession(logSession.logger);
        return { ...result, logSessionId: logSession.sessionId, logFilePath: logSession.filePath };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        Commons.Logger.error(msg);
        finishConnectionLogSession(logSession.logger);
        return { success: false, error: msg, logSessionId: logSession.sessionId, logFilePath: logSession.filePath };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.LOGIN_REGISTRY, async () => {
    const win = getWindow();
    if (!win) return { success: false, error: 'No window available' };
    const logSession = startConnectionLogSession(win);
    try {
      const result = await getTrmWorkerHost().loginRegistry(win, logSession.logger);
      finishConnectionLogSession(logSession.logger);
      return { ...result, logSessionId: logSession.sessionId, logFilePath: logSession.filePath };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      Commons.Logger.error(msg);
      finishConnectionLogSession(logSession.logger);
      return { success: false, error: msg, logSessionId: logSession.sessionId, logFilePath: logSession.filePath };
    }
  });

  ipcMain.handle(IPC_CHANNELS.LOGOUT_REGISTRY, async () => {
    return await getTrmWorkerHost().logoutRegistry();
  });

  ipcMain.on(IPC_CHANNELS.DISCONNECT_REGISTRY, () => {
    void getTrmWorkerHost().disconnectRegistry();
  });
}
