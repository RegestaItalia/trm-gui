import { Inquirer as CommonsInquirer, Logger as CommonsLogger, Logger } from 'trm-commons';
import type { BrowserWindow } from 'electron';
import { GuiInquirer } from './GuiInquirer';
import { GuiLogger } from './GuiLogger';
import { setGuiInquirer, setGuiLogger, CancellationError } from './state';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import type { ExecuteCommandResponse } from '../../shared/ipc-types';
import { getTrmWorkerHost } from './TrmWorkerHost';

export async function runCommand(
  commandName: string,
  guiArgs: Record<string, unknown>,
  browserWindow: BrowserWindow
): Promise<ExecuteCommandResponse> {
  const guiInquirer = new GuiInquirer(browserWindow);
  const guiLogger = new GuiLogger(browserWindow, false);
  const logFileSession = guiLogger.startFileSession();

  setGuiInquirer(guiInquirer);
  setGuiLogger(guiLogger);

  CommonsInquirer.inquirer = guiInquirer;
  CommonsLogger.logger = guiLogger;

  browserWindow.webContents.send(IPC_CHANNELS.COMMAND_STATE, {
    state: 'running',
    command: commandName,
    logSessionId: logFileSession.sessionId,
    logFilePath: logFileSession.filePath,
  });

  try {
    const result = await getTrmWorkerHost().executeCommand(browserWindow, guiLogger, commandName, guiArgs);
    if (!result.success) {
      browserWindow.webContents.send(IPC_CHANNELS.COMMAND_STATE, {
        state: 'error',
        command: commandName,
        error: result.error,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      });
      return {
        ...result,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      };
    }
    browserWindow.webContents.send(IPC_CHANNELS.COMMAND_STATE, {
      state: 'completed',
      command: commandName,
      logSessionId: logFileSession.sessionId,
      logFilePath: logFileSession.filePath,
    });
    return {
      ...result,
      logSessionId: logFileSession.sessionId,
      logFilePath: logFileSession.filePath,
    };
  } catch (execError: unknown) {
    const errorMessage = execError instanceof Error ? execError.message : String(execError);
    if (execError instanceof CancellationError || errorMessage === 'Action cancelled by user') {
      browserWindow.webContents.send(IPC_CHANNELS.COMMAND_STATE, {
        state: 'idle',
        command: commandName,
        logSessionId: logFileSession.sessionId,
        logFilePath: logFileSession.filePath,
      });
      return { success: false, exitCode: 130, error: 'Cancelled', logSessionId: logFileSession.sessionId, logFilePath: logFileSession.filePath };
    }
    browserWindow.webContents.send(IPC_CHANNELS.COMMAND_STATE, {
      state: 'error',
      command: commandName,
      error: errorMessage,
      logSessionId: logFileSession.sessionId,
      logFilePath: logFileSession.filePath,
    });
    Logger.error(errorMessage);
    return { success: false, exitCode: 1, error: errorMessage, logSessionId: logFileSession.sessionId, logFilePath: logFileSession.filePath };
  } finally {
    guiLogger.endFileSession();
  }
}
