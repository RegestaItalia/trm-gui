import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import type { Message } from 'trm-registry-types';
import type { ConnectSystemResponse, ConnectRegistryResponse, ConnectRegistryPayload, ConnectSystemPayload } from '../../shared/ipc-types';
import { resetDashboardDataCache } from './dashboardDataCache';

interface ConnectionContextValue {
  isSystemConnected: boolean;
  systemName?: string;
  systemAlias?: string;
  systemType?: string;
  systemUser?: string;
  systemClient?: string;
  isSystemConnecting: boolean;
  systemConnectError?: string;
  systemLogSessionId?: string;
  systemLogFilePath?: string;

  isRegistryConnected: boolean;
  registryName?: string;
  registryUser?: string;
  registryAuthType?: string;
  isRegistryConnecting: boolean;
  isRegistryAuthenticating: boolean;
  registryConnectError?: string;
  registryLogSessionId?: string;
  registryLogFilePath?: string;
  registryMessages?: Message[];

  connectSystem: (payload?: ConnectSystemPayload) => Promise<ConnectSystemResponse>;
  disconnectSystem: () => void;
  
  connectRegistry: (payload?: ConnectRegistryPayload) => Promise<ConnectRegistryResponse>;
  loginRegistry: () => Promise<ConnectRegistryResponse>;
  logoutRegistry: () => Promise<void>;
  disconnectRegistry: () => void;
}

export const ConnectionContext = createContext<ConnectionContextValue | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [isSystemConnected, setIsSystemConnected] = useState(false);
  const [systemName, setSystemName] = useState<string | undefined>();
  const [systemAlias, setSystemAlias] = useState<string | undefined>();
  const [systemType, setSystemType] = useState<string | undefined>();
  const [systemUser, setSystemUser] = useState<string | undefined>();
  const [systemClient, setSystemClient] = useState<string | undefined>();
  const [isSystemConnecting, setIsSystemConnecting] = useState(false);
  const [systemConnectError, setSystemConnectError] = useState<string | undefined>();
  const [systemLogSessionId, setSystemLogSessionId] = useState<string | undefined>();
  const [systemLogFilePath, setSystemLogFilePath] = useState<string | undefined>();

  const [isRegistryConnected, setIsRegistryConnected] = useState(false);
  const [registryName, setRegistryName] = useState<string | undefined>();
  const [registryUser, setRegistryUser] = useState<string | undefined>();
  const [registryAuthType, setRegistryAuthType] = useState<string | undefined>();
  const [isRegistryConnecting, setIsRegistryConnecting] = useState(false);
  const [isRegistryAuthenticating, setIsRegistryAuthenticating] = useState(false);
  const [registryConnectError, setRegistryConnectError] = useState<string | undefined>();
  const [registryLogSessionId, setRegistryLogSessionId] = useState<string | undefined>();
  const [registryLogFilePath, setRegistryLogFilePath] = useState<string | undefined>();
  const [registryMessages, setRegistryMessages] = useState<Message[] | undefined>();

  const connectSystem = useCallback(async (payload?: ConnectSystemPayload): Promise<ConnectSystemResponse> => {
    resetDashboardDataCache();
    setIsSystemConnecting(true);
    setSystemConnectError(undefined);
    try {
      const result = await window.electronAPI.connectSystem(payload);
      setSystemLogSessionId(result.logSessionId);
      setSystemLogFilePath(result.logFilePath);
      if (result.success) {
        setIsSystemConnected(true);
        setSystemName(result.name);
        setSystemAlias(result.alias);
        setSystemType(result.type);
        setSystemUser(result.user);
        setSystemClient(result.client);
      } else {
        setSystemConnectError(result.error);
      }
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSystemConnectError(msg);
      return { success: false, error: msg };
    } finally {
      setIsSystemConnecting(false);
    }
  }, []);

  const clearSystemConnection = useCallback(() => {
    resetDashboardDataCache();
    setIsSystemConnected(false);
    setSystemName(undefined);
    setSystemAlias(undefined);
    setSystemType(undefined);
    setSystemUser(undefined);
    setSystemClient(undefined);
    setSystemConnectError(undefined);
  }, []);

  const disconnectSystem = useCallback(() => {
    window.electronAPI.disconnectSystem();
    clearSystemConnection();
  }, [clearSystemConnection]);

  useEffect(() => {
    return window.electronAPI.onSystemConnectionLost(clearSystemConnection);
  }, [clearSystemConnection]);

  const connectRegistry = useCallback(async (payload?: ConnectRegistryPayload): Promise<ConnectRegistryResponse> => {
    setIsRegistryConnecting(true);
    setRegistryConnectError(undefined);
    try {
      const result = await window.electronAPI.connectRegistry(payload);
      setRegistryLogSessionId(result.logSessionId);
      setRegistryLogFilePath(result.logFilePath);
      if (result.success) {
        setIsRegistryConnected(true);
        setRegistryUser(result.user);
        setRegistryName(result.name);
        setRegistryAuthType(result.authType);
        setRegistryMessages(result.messages ?? []);
      } else {
        // A registry connected before stays connected: keep its messages.
        setRegistryConnectError(result.error);
      }
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setRegistryConnectError(msg);
      return { success: false, error: msg };
    } finally {
      setIsRegistryConnecting(false);
    }
  }, []);

  const loginRegistry = useCallback(async (): Promise<ConnectRegistryResponse> => {
    setIsRegistryAuthenticating(true);
    setRegistryConnectError(undefined);
    try {
      const result = await window.electronAPI.loginRegistry();
      setRegistryLogSessionId(result.logSessionId);
      setRegistryLogFilePath(result.logFilePath);
      if (result.success) {
        setRegistryUser(result.user);
        setRegistryAuthType(result.authType);
        setRegistryMessages(result.messages ?? []);
      } else {
        setRegistryConnectError(result.error);
      }
      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setRegistryConnectError(msg);
      return { success: false, error: msg };
    } finally {
      setIsRegistryAuthenticating(false);
    }
  }, []);

  const disconnectRegistry = useCallback(() => {
    window.electronAPI.disconnectRegistry();
    setIsRegistryConnected(false);
    setRegistryName(undefined);
    setRegistryUser(undefined);
    setRegistryAuthType(undefined);
    setRegistryMessages(undefined);
    setRegistryConnectError(undefined);
  }, []);

  const logoutRegistry = useCallback(async (): Promise<void> => {
    setIsRegistryAuthenticating(true);
    setRegistryConnectError(undefined);
    try {
      await window.electronAPI.logoutRegistry();
      setRegistryUser(undefined);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setRegistryConnectError(msg);
    } finally {
      setIsRegistryAuthenticating(false);
    }
  }, []);

  return (
    <ConnectionContext.Provider value={{
      isSystemConnected,
      systemName,
      systemAlias,
      systemType,
      systemUser,
      systemClient,
      isSystemConnecting,
      systemConnectError,
      systemLogSessionId,
      systemLogFilePath,
      registryName,
      isRegistryConnected,
      registryUser,
      registryAuthType,
      isRegistryConnecting,
      isRegistryAuthenticating,
      registryConnectError,
      registryLogSessionId,
      registryLogFilePath,
      registryMessages,
      connectSystem,
      disconnectSystem,
      connectRegistry,
      loginRegistry,
      logoutRegistry,
      disconnectRegistry,
    }}>
      {children}
    </ConnectionContext.Provider>
  );
}

export function useConnection(): ConnectionContextValue {
  const ctx = useContext(ConnectionContext);
  if (!ctx) throw new Error('useConnection must be used within ConnectionProvider');
  return ctx;
}
