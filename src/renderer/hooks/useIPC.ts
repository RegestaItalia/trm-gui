import { useEffect } from 'react';
import type { CommandStatePayload, WireQuestion, InquirerPrefixPayload, InquirerValidationErrorPayload, LoggerEventPayload } from '../../shared/ipc-types';

export function useIPC(
  handlers: {
    onCommandState?: (payload: CommandStatePayload) => void;
    onInquirerQuestion?: (payload: WireQuestion) => void;
    onInquirerPrefix?: (payload: InquirerPrefixPayload) => void;
    onInquirerValidationError?: (payload: InquirerValidationErrorPayload) => void;
    onLoggerEvent?: (payload: LoggerEventPayload) => void;
    onLoggerPrefix?: (payload: InquirerPrefixPayload) => void;
  }
): void {
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    const api = window.electronAPI;

    if (handlers.onCommandState) cleanups.push(api.onCommandState(handlers.onCommandState));
    if (handlers.onInquirerQuestion) cleanups.push(api.onInquirerQuestion(handlers.onInquirerQuestion));
    if (handlers.onInquirerPrefix) cleanups.push(api.onInquirerPrefix(handlers.onInquirerPrefix));
    if (handlers.onInquirerValidationError) cleanups.push(api.onInquirerValidationError(handlers.onInquirerValidationError));
    if (handlers.onLoggerEvent) cleanups.push(api.onLoggerEvent(handlers.onLoggerEvent));
    if (handlers.onLoggerPrefix) cleanups.push(api.onLoggerPrefix(handlers.onLoggerPrefix));

    return () => cleanups.forEach(fn => fn());
  }, [handlers]);
}
