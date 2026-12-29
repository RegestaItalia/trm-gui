import type { LoggerTransportProgress } from '../../shared/ipc-types';

export interface ConnectionState {
  isConnected: boolean;
  name?: string;
  type?: string;
  user?: string;
  isLoading: boolean;
  error?: string;
}

export interface RegistryState {
  currentRegistry?: string;
  isLoggedIn: boolean;
  user?: string;
  authType?: string;
  isLoading: boolean;
  error?: string;
}

export type CommandStatusCode = 'idle' | 'running' | 'waiting-question' | 'completed' | 'error';

export interface CommandState {
  status: CommandStatusCode;
  command?: string;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface CommandResult {
  success: boolean;
  exitCode: number;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export type LoggerEntryType = 'loading' | 'success' | 'error' | 'warning' | 'info' | 'log' | 'table' | 'tree' | 'registryResponse' | 'msgty' | 'progressbar' | 'forceStop';

export interface LogSession {
  id: string;
  action: string;
  startTime: number;
  endTime?: number;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  logSessionId?: string;
  logFilePath?: string;
  saved?: boolean;
}

export interface LoggerEntry {
  id: string;
  type: LoggerEntryType;
  text?: string;
  timestamp: number;
  debug?: boolean;
  /** Message flagged as important: kept visible in the action result. */
  important?: boolean;
  sessionId?: string;
  header?: string[];
  data?: string[][];
  response?: unknown;
  treeData?: unknown;
  progress?: {
    action: 'start' | 'update' | 'stop';
    format: string;
    glue: string;
    current?: number;
    total?: number;
    text?: string;
    payload?: unknown;
    multibar?: boolean;
    bars?: Array<{
      id: string;
      action: 'start' | 'update' | 'stop';
      current?: number;
      total?: number;
      payload?: unknown;
    }>;
  };
  /** Set on loading entries of a polled transport operation, updated in place at every check. */
  transport?: LoggerTransportProgress;
  logSessionId?: string;
  logFilePath?: string;
}
