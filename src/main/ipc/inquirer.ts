import type { IpcMain, BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import type { InquirerValueHelpPayload, InquirerValueHelpResponse } from '../../shared/ipc-types';
import { getGuiInquirer, CancellationError } from '../trm/state';
import { getTrmWorkerHost } from '../trm/TrmWorkerHost';

export function registerInquirerHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null
): void {
  ipcMain.on(IPC_CHANNELS.INQUIRER_ANSWER, async (_event, payload: { id: string; answer: unknown }) => {
    const inquirer = getGuiInquirer();
    if (inquirer) {
      await inquirer.resolvePrompt(payload.id, payload.answer);
    }
  });

  ipcMain.on(IPC_CHANNELS.INQUIRER_CANCEL, async (_event, payload: { id: string }) => {
    const inquirer = getGuiInquirer();
    if (inquirer) {
      await inquirer.rejectPrompt(payload.id, new CancellationError());
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.INQUIRER_SEARCH,
    async (_event, payload: { id: string; term: string }) => {
      const inquirer = getGuiInquirer();
      if (!inquirer) return { results: [] };
      return inquirer.handleSearch(payload.id, payload.term);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.INQUIRER_VALUE_HELP,
    async (_event, payload: InquirerValueHelpPayload): Promise<InquirerValueHelpResponse> => {
      const inquirer = getGuiInquirer();
      if (inquirer?.hasValueHelp(payload.valueHelpId)) {
        return inquirer.handleValueHelp(payload.valueHelpId, payload.ctx);
      }
      return getTrmWorkerHost().requestValueHelp(payload.valueHelpId, payload.ctx);
    }
  );
}
