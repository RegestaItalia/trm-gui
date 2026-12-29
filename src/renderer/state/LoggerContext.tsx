import { createContext, useContext, useState, useCallback, useRef, type ReactNode, type SetStateAction } from 'react';
import type { LoggerEventPayload } from '../../shared/ipc-types';
import type { LoggerEntry, LoggerEntryType, LogSession } from './types';

let sessionCounter = 0;
let entryCounter = 0;

function hasContent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number' || typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.some(hasContent);
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some(hasContent);
  return true;
}

function hasLoggerEntryContent(entry: Partial<LoggerEntry | LoggerEventPayload>): boolean {
  return [
    entry.text,
    entry.header,
    entry.data,
    entry.response,
    entry.treeData,
    entry.progress,
  ].some(hasContent);
}

type AddEntryOptions = Partial<LoggerEntry> & { toast?: boolean };

function mergeProgressEntry(entry: LoggerEntry, update: LoggerEntry): LoggerEntry {
  if (!entry.progress || !update.progress) return { ...entry, ...update };
  return {
    ...entry,
    ...update,
    progress: {
      ...entry.progress,
      ...update.progress,
    },
  };
}

/**
 * Every check of a polled transport operation has the same id: the entry is replaced and moved last, so it stays the
 * current loading message instead of piling up one entry per check.
 */
function appendEntry(prev: LoggerEntry[], entry: LoggerEntry): LoggerEntry[] {
  if (!entry.transport) return [...prev, entry];
  return [...prev.filter(item => item.id !== entry.id), entry];
}

interface LoggerContextValue {
  entries: LoggerEntry[];
  toastEntries: LoggerEntry[];
  sessions: LogSession[];
  allEntries: LoggerEntry[];
  addEntry: (type: LoggerEntryType, text?: string, extra?: AddEntryOptions) => void;
  consumeToastEntries: (ids: string[]) => void;
  clear: () => void;
  clearHistory: () => void;
  startSession: (action: string, file?: Pick<LogSession, 'logSessionId' | 'logFilePath'>) => void;
  endSession: () => void;
  currentSession: LogSession | null;
  markSessionCancelled: () => void;
  markSessionError: () => void;
  markSessionSaved: (sessionId: string) => Promise<void>;
  setCurrentSessionFile: (file: Pick<LogSession, 'logSessionId' | 'logFilePath'>) => void;
  recordDetachedSession: (action: string, file: Pick<LogSession, 'logSessionId' | 'logFilePath'>, status?: LogSession['status']) => void;
  importSession: (session: LogSession, entries: LoggerEventPayload[]) => void;
}

export const LoggerContext = createContext<LoggerContextValue | null>(null);

export function LoggerProvider({ children }: { children: ReactNode }): JSX.Element {
  const [entries, setEntries] = useState<LoggerEntry[]>([]);
  const [toastEntries, setToastEntries] = useState<LoggerEntry[]>([]);
  const [allEntries, setAllEntries] = useState<LoggerEntry[]>([]);
  const [sessions, setSessions] = useState<LogSession[]>([]);
  const [currentSession, setCurrentSession] = useState<LogSession | null>(null);
  const currentSessionRef = useRef<LogSession | null>(null);
  const sessionsRef = useRef<LogSession[]>([]);
  const pendingStatusRef = useRef<LogSession['status'] | null>(null);

  const updateSessions = useCallback((updater: SetStateAction<LogSession[]>) => {
    setSessions(prev => {
      const next = typeof updater === 'function'
        ? (updater as (value: LogSession[]) => LogSession[])(prev)
        : updater;
      sessionsRef.current = next;
      return next;
    });
  }, []);

  const startSession = useCallback((action: string, file?: Pick<LogSession, 'logSessionId' | 'logFilePath'>) => {
    const session: LogSession = {
      id: `session-${++sessionCounter}`,
      action,
      startTime: Date.now(),
      status: 'running',
      logSessionId: file?.logSessionId,
      logFilePath: file?.logFilePath,
      saved: false,
    };
    pendingStatusRef.current = null;
    currentSessionRef.current = session;
    setCurrentSession(session);
    updateSessions(prev => [...prev, session]);
    setEntries([]);
  }, [updateSessions]);

  const endSession = useCallback(() => {
    const session = currentSessionRef.current;
    if (!session) return;
    const status = pendingStatusRef.current || 'completed';
    const ended = { ...session, status, endTime: Date.now() };
    pendingStatusRef.current = null;
    currentSessionRef.current = null;
    setCurrentSession(null);
    updateSessions(prev => prev.map(s => s.id === ended.id ? ended : s));
  }, [updateSessions]);

  const markSessionCancelled = useCallback(() => {
    pendingStatusRef.current = 'cancelled';
  }, []);

  const markSessionError = useCallback(() => {
    pendingStatusRef.current = 'error';
  }, []);

  const setCurrentSessionFile = useCallback((file: Pick<LogSession, 'logSessionId' | 'logFilePath'>) => {
    const session = currentSessionRef.current;
    if (!session || (!file.logSessionId && !file.logFilePath)) return;
    const updated = {
      ...session,
      logSessionId: session.logSessionId || file.logSessionId,
      logFilePath: session.logFilePath || file.logFilePath,
    };
    currentSessionRef.current = updated;
    setCurrentSession(updated);
    updateSessions(prev => prev.map(s => s.id === session.id ? updated : s));
  }, [updateSessions]);

  const addEntry = useCallback((type: LoggerEntryType, text?: string, extra?: AddEntryOptions) => {
    if (!hasLoggerEntryContent({ text, ...extra })) return;
    const { toast, ...entryExtra } = extra || {};

    const matchedSession = entryExtra.logSessionId || entryExtra.logFilePath
      ? sessionsRef.current.find(session =>
        (entryExtra.logSessionId && session.logSessionId === entryExtra.logSessionId)
        || (entryExtra.logFilePath && session.logFilePath === entryExtra.logFilePath)
      )
      : null;
    const currentSessionHasFile = Boolean(currentSessionRef.current?.logSessionId || currentSessionRef.current?.logFilePath);
    const currentSessionMatchesLog = currentSessionRef.current
      && (!currentSessionHasFile
        || ((!entryExtra.logSessionId || currentSessionRef.current.logSessionId === entryExtra.logSessionId)
          && (!entryExtra.logFilePath || currentSessionRef.current.logFilePath === entryExtra.logFilePath)));
    const hasLogFile = Boolean(entryExtra.logSessionId || entryExtra.logFilePath);
    const isDetachedFromForeground = hasLogFile && !currentSessionMatchesLog;
    const shouldToast = Boolean(toast || isDetachedFromForeground);

    const entry: LoggerEntry = {
      id: entryExtra.id || `log-${++entryCounter}`,
      type,
      text,
      timestamp: Date.now(),
      sessionId: matchedSession?.id || (currentSessionMatchesLog ? currentSessionRef.current?.id : undefined),
      ...entryExtra,
    };
    if (type === 'progressbar') {
      const progressAction = entry.progress?.action;
      const updateExisting = (prev: LoggerEntry[]) => {
        const existingIndex = prev.findIndex(item => item.id === entry.id);
        if (existingIndex < 0) return progressAction === 'stop' ? prev : [...prev, entry];
        const next = [...prev];
        next[existingIndex] = mergeProgressEntry(next[existingIndex], entry);
        return next;
      };
      const updateHistory = (prev: LoggerEntry[]) => {
        const existingIndex = prev.findIndex(item => item.id === entry.id);
        if (existingIndex < 0) return [...prev, entry];
        const next = [...prev];
        next[existingIndex] = mergeProgressEntry(next[existingIndex], entry);
        return next;
      };
      if (isDetachedFromForeground) {
        setToastEntries(updateExisting);
      } else {
        setEntries(updateExisting);
      }
      if (shouldToast && !isDetachedFromForeground) {
        setToastEntries(updateExisting);
      }
      setAllEntries(updateHistory);
      return;
    }
    if (isDetachedFromForeground) {
      setToastEntries(prev => appendEntry(prev, entry));
    } else {
      setEntries(prev => appendEntry(prev, entry));
    }
    if (shouldToast && !isDetachedFromForeground) {
      setToastEntries(prev => appendEntry(prev, entry));
    }
    setAllEntries(prev => appendEntry(prev, entry));
    if (entry.sessionId && (entry.logSessionId || entry.logFilePath)) {
      if (currentSessionRef.current?.id === entry.sessionId) {
        const updated = {
          ...currentSessionRef.current,
          logSessionId: currentSessionRef.current.logSessionId || entry.logSessionId,
          logFilePath: currentSessionRef.current.logFilePath || entry.logFilePath,
        };
        currentSessionRef.current = updated;
        setCurrentSession(updated);
      }
      updateSessions(prev => prev.map(session => session.id === entry.sessionId ? {
        ...session,
        logSessionId: session.logSessionId || entry.logSessionId,
        logFilePath: session.logFilePath || entry.logFilePath,
      } : session));
    }
  }, [updateSessions]);

  const consumeToastEntries = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const consumedIds = new Set(ids);
    setToastEntries(prev => prev.filter(entry => !consumedIds.has(entry.id)));
  }, []);

  const recordDetachedSession = useCallback((
    action: string,
    file: Pick<LogSession, 'logSessionId' | 'logFilePath'>,
    status: LogSession['status'] = 'completed',
  ) => {
    if (!file.logSessionId && !file.logFilePath) return;
    const existing = sessionsRef.current.find(session =>
      (file.logSessionId && session.logSessionId === file.logSessionId)
      || (file.logFilePath && session.logFilePath === file.logFilePath)
    );
    const session = existing || {
      id: `session-${++sessionCounter}`,
      action,
      startTime: Date.now(),
      status: 'running' as const,
      logSessionId: file.logSessionId,
      logFilePath: file.logFilePath,
      saved: false,
    };
    const ended = {
      ...session,
      action,
      status,
      endTime: Date.now(),
      logSessionId: session.logSessionId || file.logSessionId,
      logFilePath: session.logFilePath || file.logFilePath,
    };
    const nextSessions = existing
      ? sessionsRef.current.map(item => item.id === existing.id ? ended : item)
      : [...sessionsRef.current, ended];
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    setAllEntries(prev => prev.map(entry => {
      const matches = (file.logSessionId && entry.logSessionId === file.logSessionId)
        || (file.logFilePath && entry.logFilePath === file.logFilePath);
      return matches ? { ...entry, sessionId: ended.id } : entry;
    }));
    setToastEntries(prev => prev.map(entry => {
      const matches = (file.logSessionId && entry.logSessionId === file.logSessionId)
        || (file.logFilePath && entry.logFilePath === file.logFilePath);
      return matches ? { ...entry, sessionId: ended.id } : entry;
    }));
  }, []);

  const markSessionSaved = useCallback(async (sessionId: string) => {
    const session = sessions.find(s => s.id === sessionId);
    if (!session?.logSessionId) return;
    const result = await window.electronAPI.markLogFileSaved(session.logSessionId);
    if (!result.success) throw new Error(result.error || 'Unable to save log file');
    if (currentSessionRef.current?.id === sessionId) {
      const updated = { ...currentSessionRef.current, saved: true };
      currentSessionRef.current = updated;
      setCurrentSession(updated);
    }
    updateSessions(prev => prev.map(s => s.id === sessionId ? { ...s, saved: true } : s));
    const entry: LoggerEntry = {
      id: `log-${++entryCounter}`,
      type: 'success',
      text: `Saved log output "${session.logFilePath || session.logSessionId}".`,
      timestamp: Date.now(),
      logSessionId: session.logSessionId,
      logFilePath: session.logFilePath,
    };
    setEntries(prev => [...prev, entry]);
  }, [sessions, updateSessions]);

  const importSession = useCallback((session: LogSession, importedEntries: LoggerEventPayload[]) => {
    updateSessions(prev => {
      if (prev.some(s => s.id === session.id)) return prev;
      return [...prev, session];
    });
    const mappedEntries = importedEntries
      .filter(hasLoggerEntryContent)
      .map(entry => ({
        ...entry,
        sessionId: session.id,
      })) as LoggerEntry[];
    const entries = mappedEntries.reduce<LoggerEntry[]>((acc, entry) => {
      if (entry.type !== 'progressbar') return appendEntry(acc, entry);
      const existingIndex = acc.findIndex(item => item.id === entry.id);
      if (existingIndex < 0) return [...acc, entry];
      const next = [...acc];
      next[existingIndex] = mergeProgressEntry(next[existingIndex], entry);
      return next;
    }, []);
    setAllEntries(prev => {
      const existingIds = new Set(prev.map(entry => entry.id));
      return [...prev, ...entries.filter(entry => !existingIds.has(entry.id))];
    });
  }, [updateSessions]);

  const clear = useCallback(() => {
    setEntries([]);
  }, []);

  const clearHistory = useCallback(() => {
    setEntries([]);
    setToastEntries([]);
    setAllEntries([]);
    updateSessions([]);
    setCurrentSession(null);
    currentSessionRef.current = null;
    pendingStatusRef.current = null;
  }, [updateSessions]);

  return (
    <LoggerContext.Provider value={{ entries, toastEntries, sessions, allEntries, addEntry, consumeToastEntries, clear, clearHistory, startSession, endSession, currentSession, markSessionCancelled, markSessionError, markSessionSaved, setCurrentSessionFile, recordDetachedSession, importSession }}>
      {children}
    </LoggerContext.Provider>
  );
}

export function useLogger(): LoggerContextValue {
  const ctx = useContext(LoggerContext);
  if (!ctx) throw new Error('useLogger must be used within LoggerProvider');
  return ctx;
}
