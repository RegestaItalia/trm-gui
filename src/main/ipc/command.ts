import type { IpcMain, BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import { runCommand } from '../trm/CommandRunner';
import { markLogFileSaved } from '../trm/LogFileSessions';
import { getStartupLogSession } from '../trm/startup';
import { getTrmWorkerHost } from '../trm/TrmWorkerHost';
import { downloadSoftwareUpdate } from '../SoftwareUpdater';

export function registerCommandHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null
): void {
  ipcMain.handle(
    IPC_CHANNELS.EXECUTE_COMMAND,
    async (_event, payload: { command: string; args: Record<string, unknown> }) => {
      const win = getWindow();
      if (!win) return { success: false, exitCode: 1, error: 'No window available' };

      return runCommand(payload.command, payload.args, win);
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_COMMAND_METADATA, async () => getTrmWorkerHost().getCommandMetadata());

  ipcMain.handle(IPC_CHANNELS.MARK_LOG_FILE_SAVED, async (_event, payload: { sessionId: string }) => {
    try {
      return { success: markLogFileSaved(payload.sessionId) };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      return { success: false, error };
    }
  });

  ipcMain.handle(IPC_CHANNELS.GET_STARTUP_LOG_SESSION, async () => getStartupLogSession());
  ipcMain.handle(IPC_CHANNELS.GET_SOFTWARE_UPDATE, async () => getTrmWorkerHost().getSoftwareUpdate());
  ipcMain.handle(IPC_CHANNELS.GET_APPLICATION_INFO, async () => getTrmWorkerHost().getApplicationInfo());
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_SOFTWARE_UPDATE, async () => {
    const win = getWindow();
    if (!win) throw new Error('No window available');
    return downloadSoftwareUpdate(win);
  });
}
