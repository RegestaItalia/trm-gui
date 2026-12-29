import type { ILogger, ILoggerProgressbar, ILoggerMultibar } from 'trm-commons';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-types';
import type { LoggerEventPayload, LoggerTransportProgress } from '../../shared/ipc-types';
import { LogFileWriter } from './LogFileWriter';
import { safeJsonStringify, toIpcSafeValue } from './ipcSafe';

/** Message options of trm-commons loggers (`LogMessageOptions`). */
type LogMessageOptions = { important?: boolean };
/** Progress of a polled transport operation (trm-commons `TransportProgress`). */
type TransportProgress = LoggerTransportProgress & { text: string };

let idCounter = 0;
function nextId(): string {
  return `log-${Date.now()}-${++idCounter}`;
}

class GuiProgressbar implements ILoggerProgressbar {
  private id: string;
  private current: number | undefined;
  private total: number | undefined;
  private payload: unknown;

  constructor(
    private format: string,
    private glue: string,
    private sendEvent: (payload: Partial<LoggerEventPayload>) => void
  ) {
    this.id = nextId();
    this.sendEvent({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'start', format, glue },
    });
  }

  start(total: number, startValue: number, payload?: unknown): void {
    this.current = startValue;
    this.total = total;
    this.payload = payload;
    this.sendEvent({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'update', format: this.format, glue: this.glue, current: startValue, total, payload },
    });
  }

  update(current: number, payload?: unknown): void {
    this.current = current;
    if (payload !== undefined) this.payload = payload;
    this.sendEvent({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'update', format: this.format, glue: this.glue, current, payload: this.payload },
    });
  }

  stop(): void {
    this.sendEvent({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'stop', format: this.format, glue: this.glue, current: this.current, total: this.total, payload: this.payload },
    });
  }
}

class GuiMultibar implements ILoggerMultibar {
  private id = nextId();
  private bars = new Map<string, {
    action: 'start' | 'update' | 'stop';
    current?: number;
    total?: number;
    payload?: unknown;
  }>();

  constructor(
    private format: string,
    private glue: string,
    private sendEvent: (payload: Partial<LoggerEventPayload>) => void
  ) {
    this.emit('start');
  }

  private emit(action: 'start' | 'update' | 'stop'): void {
    this.sendEvent({
      id: this.id,
      type: 'progressbar',
      progress: {
        action,
        format: this.format,
        glue: this.glue,
        multibar: true,
        bars: [...this.bars.entries()].map(([id, bar]) => ({ id, ...bar })),
      },
    });
  }

  create(total: number, startValue: number, payload?: unknown): ILoggerProgressbar {
    const id = nextId();
    this.bars.set(id, { action: 'update', current: startValue, total, payload });
    this.emit('update');
    return {
      start: (nextTotal: number, nextStartValue: number, nextPayload?: unknown) => {
        this.bars.set(id, { action: 'update', current: nextStartValue, total: nextTotal, payload: nextPayload });
        this.emit('update');
      },
      update: (current: number, nextPayload?: unknown) => {
        const previous = this.bars.get(id);
        this.bars.set(id, {
          action: 'update',
          current,
          total: previous?.total,
          payload: nextPayload !== undefined ? nextPayload : previous?.payload,
        });
        this.emit('update');
      },
      stop: () => {
        const previous = this.bars.get(id);
        this.bars.set(id, { ...previous, action: 'stop' });
        this.emit('update');
      },
    };
  }

  stop(): void {
    this.emit('stop');
  }
}

export class GuiLogger implements ILogger {
  debug = false;
  private prefix = '';
  private fileWriter: LogFileWriter | null = null;

  constructor(private browserWindow: BrowserWindow, debug?: boolean) {
    if (debug !== undefined) this.debug = debug;
  }

  startFileSession(): { sessionId: string; filePath: string } {
    this.fileWriter = new LogFileWriter();
    return {
      sessionId: this.fileWriter.getSessionId(),
      filePath: this.fileWriter.getFilePath(),
    };
  }

  endFileSession(): void {
    this.fileWriter?.end();
    this.fileWriter = null;
  }

  private append(text: string, type: string): void {
    this.fileWriter?.append(text, type);
  }

  private emit(type: LoggerEventPayload['type'], text?: string, extra?: Partial<LoggerEventPayload>): void {
    const payload: LoggerEventPayload = {
      id: nextId(),
      type,
      text,
      timestamp: Date.now(),
      logSessionId: this.fileWriter?.getSessionId(),
      logFilePath: this.fileWriter?.getFilePath(),
      ...extra,
    };
    const safePayload = toIpcSafeValue(payload) as LoggerEventPayload;
    if (payload.debug) {
      console.log(`[TRM-DEBUG] ${payload.type}: ${payload.text ?? ''}`);
    }
    this.send(IPC_CHANNELS.LOGGER_EVENT, safePayload);
  }

  /**
   * The window can be closed while the action still runs (macOS keeps the app alive): the file log goes
   * on, and the UI events are dropped instead of throwing "Object has been destroyed".
   */
  private send(channel: string, payload: unknown): void {
    if (this.browserWindow.isDestroyed()) return;
    this.browserWindow.webContents.send(channel, payload);
  }

  setPrefix(text: string): void {
    this.prefix = text;
    this.send(IPC_CHANNELS.LOGGER_PREFIX, { prefix: text, action: 'set' });
  }

  removePrefix(): void {
    this.prefix = '';
    this.send(IPC_CHANNELS.LOGGER_PREFIX, { prefix: '', action: 'remove' });
  }

  getPrefix(): string {
    return this.prefix;
  }

  loading(text: string, debug?: boolean): void { this.append(text, 'WAIT'); this.emit('loading', text, { debug }); }
  /**
   * One loading entry per transport operation, updated in place at every check: a short title, with the step
   * and the elapsed time shown apart. The log file keeps the full message of every check.
   */
  transportProgress(progress: TransportProgress, debug?: boolean): void {
    this.append(progress.text, 'WAIT');
    const { trkorr, action, started, step, unchangedSince } = progress;
    this.emit('loading', `${action === 'release' ? 'Releasing' : 'Importing'} ${trkorr}`, {
      id: `transport-${action}-${trkorr}-${started}`,
      debug,
      transport: { trkorr, action, started, step, unchangedSince },
    });
  }
  forceStop(): void { this.emit('forceStop'); }
  success(text: string, debug?: boolean, options?: LogMessageOptions): void { this.append(text, 'OK  '); this.emit('success', text, { debug, important: options?.important }); }
  error(text: string, debug?: boolean, options?: LogMessageOptions): void { this.append(text, 'ERR '); this.emit('error', text, { debug, important: options?.important }); }
  warning(text: string, debug?: boolean, options?: LogMessageOptions): void { this.append(text, 'WARN'); this.emit('warning', text, { debug, important: options?.important }); }
  info(text: string, debug?: boolean, options?: LogMessageOptions): void { this.append(text, 'INFO'); this.emit('info', text, { debug, important: options?.important }); }
  log(text: string, debug?: boolean, options?: LogMessageOptions): void { this.append(text, 'LOG '); this.emit('log', text, { debug, important: options?.important }); }

  table(header: string[], data: string[][], debug?: boolean): void {
    this.append(`${JSON.stringify(header)}${JSON.stringify(data)}`, 'TABL');
    this.emit('table', undefined, { header, data, debug });
  }

  registryResponse(response: unknown, debug?: boolean): void {
    const safeResponse = toIpcSafeValue(response);
    this.append(safeJsonStringify(safeResponse), 'REG ');
    this.emit('registryResponse', undefined, { response: safeResponse, debug });
  }

  tree(treeData: unknown, debug?: boolean): void {
    const safeTreeData = toIpcSafeValue(treeData);
    this.append(safeJsonStringify(safeTreeData), 'TREE');
    this.emit('tree', undefined, { treeData: safeTreeData, debug });
  }

  msgty(msgty: string, text: string, debug?: boolean, options?: LogMessageOptions): void {
    this.append(text, msgty.padEnd(4).slice(0, 4));
    this.emit('msgty', text, { debug, important: options?.important });
  }

  progressbar(format: string, glue: string): ILoggerProgressbar {
    return new GuiProgressbar(format, glue, (p) => this.emit(p.type as any, p.text, p));
  }

  multibar(format: string, glue: string): ILoggerMultibar {
    return new GuiMultibar(format, glue, (p) => this.emit(p.type as any, p.text, p));
  }
}
