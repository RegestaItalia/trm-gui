import { useCallback, useEffect, useRef, useState } from 'react';
import type { useLogger } from '../state/LoggerContext';
import type { RegistryNavigationResult } from '../../shared/ipc-types';

export interface Loaded<T> {
  key: string;
  result?: RegistryNavigationResult<T>;
}

export type RecordSession = ReturnType<typeof useLogger>['recordDetachedSession'];

export function toErrorResult<T>(err: unknown): RegistryNavigationResult<T> {
  return { status: 'error', message: err instanceof Error ? err.message : String(err) };
}

export function recordResult(record: RecordSession, action: string, result: RegistryNavigationResult<unknown>): void {
  if (!result.logSessionId && !result.logFilePath) return;
  record(action, {
    logSessionId: result.logSessionId,
    logFilePath: result.logFilePath,
  }, result.status === 'error' ? 'error' : 'completed');
}

/**
 * Reads registry data on demand: only while `enabled`, once per `key` (package release), dropping answers
 * that arrive after the key changed.
 */
export function useLazyRegistryRead<T>(
  enabled: boolean,
  key: string | null,
  read: () => Promise<RegistryNavigationResult<T>>,
  action: string,
  record: RecordSession,
): [Loaded<T> | null, () => void] {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  const load = useCallback((loadKey: string) => {
    setLoaded({ key: loadKey });
    void readRef.current()
      .catch((err: unknown) => toErrorResult<T>(err))
      .then(result => {
        recordResult(record, action, result);
        setLoaded(previous => previous?.key === loadKey ? { key: loadKey, result } : previous);
      });
  }, [action, record]);

  useEffect(() => {
    if (!enabled || !key || loaded?.key === key) return;
    load(key);
  }, [enabled, key, load, loaded?.key]);

  const reload = useCallback(() => {
    if (key) load(key);
  }, [key, load]);

  return [loaded?.key === key ? loaded : null, reload];
}
