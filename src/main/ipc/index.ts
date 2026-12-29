import type { IpcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import { registerCommandHandlers } from './command';
import { registerConnectionHandlers } from './connections';
import { registerInquirerHandlers } from './inquirer';
import { registerDashboardHandlers } from './dashboard';
import { registerRegistryHandlers } from './registry';

export function registerAllHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null
): void {
  registerCommandHandlers(ipcMain, getWindow);
  registerConnectionHandlers(ipcMain, getWindow);
  registerInquirerHandlers(ipcMain, getWindow);
  registerDashboardHandlers(ipcMain, getWindow);
  registerRegistryHandlers(ipcMain, getWindow);
}
