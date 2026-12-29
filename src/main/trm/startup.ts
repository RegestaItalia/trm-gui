import type { BrowserWindow } from 'electron';
import { Inquirer as CommonsInquirer, Logger as CommonsLogger, Logger } from 'trm-commons';
import { GuiInquirer } from './GuiInquirer';
import { GuiLogger } from './GuiLogger';
import { setGuiInquirer, setGuiLogger, setStartupDone, isStartupDone } from './state';
import { StartupLogger } from './StartupLogger';
import type { StartupLogSessionPayload } from '../../shared/ipc-types';
import { getTrmWorkerHost } from './TrmWorkerHost';

let startupPromise: Promise<void> | null = null;
let startupLogSession: StartupLogSessionPayload | null = null;

export function getStartupLogSession(): StartupLogSessionPayload | null {
  return startupLogSession;
}

export async function startup(win: BrowserWindow): Promise<void> {
  if (isStartupDone()) return;
  if (startupPromise) return startupPromise;

  startupPromise = new Promise(async (res, rej) => {
    const guiInquirer = new GuiInquirer(win);
    const guiLogger = new GuiLogger(win, true);
    const startupLogger = new StartupLogger();
    setGuiInquirer(guiInquirer);
    setGuiLogger(guiLogger);
    CommonsInquirer.inquirer = guiInquirer;
    CommonsLogger.logger = startupLogger;

    try {
      Logger.loading('TRM startup...');
      await getTrmWorkerHost().initialize(win, startupLogger);
      setStartupDone(true);
      Logger.success('Startup completed');
      startupLogger.end('completed');
      startupLogSession = startupLogger.getSession();

      CommonsLogger.logger = guiLogger;
      res();
    } catch (err: unknown) {
      Logger.error(err instanceof Error ? err.message : String(err), true);
      startupLogger.end('error');
      startupLogSession = startupLogger.getSession();
      CommonsLogger.logger = guiLogger;
      rej(err);
    }
  });

  try {
    await startupPromise;
  } finally {
    startupPromise = null;
  }
}
