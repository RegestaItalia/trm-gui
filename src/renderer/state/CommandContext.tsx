import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import type { CommandState, CommandResult } from './types';
import type { CommandStatePayload } from '../../shared/ipc-types';

interface CommandContextValue {
  commandState: CommandState;
  commandResult: CommandResult | null;
  failedCommandArgs: Readonly<Record<string, Record<string, unknown>>>;
  executeCommand: (command: string, args: Record<string, unknown>) => Promise<CommandResult>;
  resetCommandState: () => void;
}

export const CommandContext = createContext<CommandContextValue | null>(null);

export function CommandProvider({ children }: { children: ReactNode }): JSX.Element {
  const [commandState, setCommandState] = useState<CommandState>({ status: 'idle' });
  const [commandResult, setCommandResult] = useState<CommandResult | null>(null);
  const [failedCommandArgs, setFailedCommandArgs] = useState<Record<string, Record<string, unknown>>>({});
  const [internalResolve, setInternalResolve] = useState<((result: CommandResult) => void) | null>(null);

  useEffect(() => {
    return window.electronAPI.onCommandState((payload: CommandStatePayload) => {
      setCommandState({
        status: payload.state,
        command: payload.command,
        error: payload.error,
        logSessionId: payload.logSessionId,
        logFilePath: payload.logFilePath,
      });

      if (payload.state === 'completed' || payload.state === 'error') {
        setInternalResolve(null);
      }
    });
  }, []);

  const executeCommand = useCallback(async (command: string, args: Record<string, unknown>): Promise<CommandResult> => {
    setCommandState({ status: 'running', command });
    setCommandResult(null);

    try {
      const result = await window.electronAPI.executeCommand({ command, args });
      setCommandResult(result);
      if (result.success) {
        setFailedCommandArgs(current => {
          if (!(command in current)) return current;
          const next = { ...current };
          delete next[command];
          return next;
        });
      } else if (result.exitCode !== 130) {
        setFailedCommandArgs(current => ({ ...current, [command]: { ...args } }));
      }
      if (result.exitCode === 130) {
        setCommandState({ status: 'idle' });
      } else {
        setCommandState({
          status: result.success ? 'completed' : 'error',
          command,
          error: result.error,
          logSessionId: result.logSessionId,
          logFilePath: result.logFilePath,
        });
      }
      return result;
    } catch (err) {
      const errorResult: CommandResult = { success: false, exitCode: 1, error: String(err) };
      setFailedCommandArgs(current => ({ ...current, [command]: { ...args } }));
      setCommandResult(errorResult);
      setCommandState({ status: 'error', command, error: String(err) });
      return errorResult;
    }
  }, []);

  const resetCommandState = useCallback(() => {
    setCommandState({ status: 'idle' });
    setCommandResult(null);
  }, []);

  return (
    <CommandContext.Provider value={{ commandState, commandResult, failedCommandArgs, executeCommand, resetCommandState }}>
      {children}
    </CommandContext.Provider>
  );
}

export function useCommand(): CommandContextValue {
  const ctx = useContext(CommandContext);
  if (!ctx) throw new Error('useCommand must be used within CommandProvider');
  return ctx;
}
