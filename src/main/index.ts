import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import path from 'path';
import * as Splashscreen from '@trodi/electron-splashscreen';
import { Logger } from 'trm-commons';
import { registerAllHandlers } from './ipc';
import { startup } from './trm/startup';
import { cleanupUnsavedLogFiles } from './trm/LogFileSessions';
import { getTrmWorkerHost } from './trm/TrmWorkerHost';
import { IPC_CHANNELS, type WindowControlAction } from '../shared/ipc-types';
import { cleanupSoftwareUpdateDirectory } from './SoftwareUpdater';

let mainWindow: BrowserWindow | null = null;
cleanupUnsavedLogFiles();

function formatProcessError(err: unknown): string {
  if (err instanceof Error) return err.stack || err.message;
  return String(err);
}

process.on('uncaughtException', (err) => {
  console.error('[TRM-FATAL] uncaughtException');
  console.error(formatProcessError(err));
  cleanupUnsavedLogFiles('the application crashed (uncaught exception) while the action was running');
  app.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[TRM-FATAL] unhandledRejection');
  console.error(formatProcessError(reason));
  cleanupUnsavedLogFiles('the application crashed (unhandled rejection) while the action was running');
  app.exit(1);
});

/** Set once the user accepted to quit (or nothing needed confirming): later quit steps don't ask again. */
let quitConfirmed = false;
let quitCleanupDone = false;

/**
 * trm-core has no cancellation API: quitting stops the worker in the middle of the action, without the
 * rollback of its workflow (SAP locks, transports and action log rows can be left behind). Asks before
 * doing that; quits without asking when no action is running.
 */
function confirmQuit(): boolean {
  if (quitConfirmed) return true;
  const command = getTrmWorkerHost().getRunningCommand();
  if (command) {
    const options: Electron.MessageBoxSyncOptions = {
      type: 'warning',
      title: 'Action in progress',
      message: `The "${command}" action is still running.`,
      detail: 'Quitting now interrupts it without rolling it back: SAP locks, transports or other '
        + 'changes it already made may be left behind and need manual cleanup.\n\n'
        + 'Its log is kept in the TRM logs folder.',
      buttons: ['Keep Running', 'Quit Anyway'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    };
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const choice = parent ? dialog.showMessageBoxSync(parent, options) : dialog.showMessageBoxSync(options);
    if (choice !== 1) return false;
  }
  quitConfirmed = true;
  return true;
}

function getSplashTemplatePath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'splash', 'splash.html');
  }

  return path.join(__dirname, '../../src/renderer/assets/splash.html');
}

const EXTERNAL_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function openExternalUrl(url: string): void {
  try {
    if (EXTERNAL_URL_PROTOCOLS.has(new URL(url).protocol)) void shell.openExternal(url);
  } catch {
    // not a URL: nothing to open
  }
}

/**
 * Links never open inside the app: web and mail links (`target="_blank"` or a plain navigation away from
 * the app page) go to the default browser or mail client; anything else is ignored.
 */
function routeLinksToDefaultBrowser(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL();
    let sameOrigin = false;
    try {
      sameOrigin = !current || new URL(url).origin === new URL(current).origin;
    } catch {
      sameOrigin = false;
    }
    if (sameOrigin) return;
    event.preventDefault();
    openExternalUrl(url);
  });
}

async function createWindow(): Promise<void> {
  const isMac = process.platform === 'darwin';
  const isWindows = process.platform === 'win32';
  const windowOpts: Electron.BrowserWindowConstructorOptions = {
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const } : {}),
    ...(isMac ? { trafficLightPosition: { x: 16, y: 15 } } : {}),
    ...(isWindows ? { frame: false } : {}),
    show: false,
  };

  mainWindow = Splashscreen.initSplashScreen({
    windowOpts,
    templateUrl: getSplashTemplatePath(),
    splashScreenOpts: {
      width: 520,
      height: 360,
      transparent: true,
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      webPreferences: {
        sandbox: false,
      },
    },
    delay: 0,
    minVisible: 500,
  });

  routeLinksToDefaultBrowser(mainWindow);

  const isDev = !app.isPackaged;

  try {
    await startup(mainWindow);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    Logger.error(errorMessage);
    // Hide the (always-on-top) splash screen so it doesn't cover the error dialog.
    // Hide rather than destroy: closing the last window would trigger app.quit().
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) win.hide();
    });
    dialog.showErrorBox('TRM startup failed', errorMessage);
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) win.destroy();
    });
    mainWindow = null;
    cleanupUnsavedLogFiles('TRM startup failed');
    app.exit(1);
    return;
  }

  if (isDev) {
    mainWindow.loadURL('http://127.0.0.1:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  // On Windows/Linux closing the window quits the app: ask before the window goes away.
  // On macOS the app (and the action) keeps running; quitting asks in 'before-quit'.
  mainWindow.on('close', (event) => {
    if (process.platform !== 'darwin' && !confirmQuit()) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  cleanupSoftwareUpdateDirectory();
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
  }
  registerAllHandlers(ipcMain, () => mainWindow);
  ipcMain.on(IPC_CHANNELS.WINDOW_CONTROL, (_event, action: WindowControlAction) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    if (action === 'minimize') {
      mainWindow.minimize();
      return;
    }

    if (action === 'maximize') {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
      return;
    }

    if (action === 'close') {
      mainWindow.close();
    }
  });
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (!confirmQuit()) {
    event.preventDefault();
    return;
  }
  if (quitCleanupDone) return;
  quitCleanupDone = true;
  // Electron doesn't wait for this handler: clean up synchronously, before the worker is stopped.
  // The log of an action still running is closed as interrupted and kept, never deleted.
  cleanupUnsavedLogFiles('the application was quit while the action was running');
  void getTrmWorkerHost().shutdown().catch(() => undefined);
});

process.on('exit', () => {
  cleanupUnsavedLogFiles('the application exited while the action was running');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    cleanupUnsavedLogFiles(`the application was stopped (${signal}) while the action was running`);
    process.exit(0);
  });
}

export { mainWindow };
