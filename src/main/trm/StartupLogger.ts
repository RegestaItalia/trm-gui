import type { ILogger, ILoggerMultibar, ILoggerProgressbar } from 'trm-commons';
import type { LoggerEventPayload, StartupLogSessionPayload } from '../../shared/ipc-types';
import { LogFileWriter } from './LogFileWriter';
import { safeJsonStringify, toIpcSafeValue } from './ipcSafe';

let idCounter = 0;
function nextId(): string {
  return `startup-log-${Date.now()}-${++idCounter}`;
}

class StartupProgressbar implements ILoggerProgressbar {
  private id = nextId();

  constructor(
    private format: string,
    private glue: string,
    private emit: (payload: Partial<LoggerEventPayload>) => void
  ) {
    this.emit({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'start', format, glue },
    });
  }

  start(total: number, startValue: number, _payload?: unknown): void {
    this.emit({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'update', format: this.format, glue: this.glue, current: startValue, total },
    });
  }

  update(current: number, _payload?: unknown): void {
    this.emit({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'update', format: this.format, glue: this.glue, current },
    });
  }

  stop(): void {
    this.emit({
      id: this.id,
      type: 'progressbar',
      progress: { action: 'stop', format: this.format, glue: this.glue },
    });
  }
}

class StartupMultibar implements ILoggerMultibar {
  constructor(private emit: (payload: Partial<LoggerEventPayload>) => void) {}

  create(total: number, startValue: number, _payload?: unknown): ILoggerProgressbar {
    const bar = new StartupProgressbar('multibar', 'default', this.emit);
    bar.start(total, startValue);
    return bar;
  }

  stop(): void {
    this.emit({
      type: 'progressbar',
      progress: { action: 'stop', format: 'multibar', glue: 'default' },
    });
  }
}

export class StartupLogger implements ILogger {
  debug = true;
  private readonly writer = new LogFileWriter();
  private readonly startTime = Date.now();
  private endTime: number | undefined;
  private status: StartupLogSessionPayload['session']['status'] = 'running';
  private prefix = '';
  private readonly entries: LoggerEventPayload[] = [];

  getSession(): StartupLogSessionPayload {
    return {
      session: {
        id: `startup-${this.writer.getSessionId()}`,
        action: 'Startup',
        startTime: this.startTime,
        endTime: this.endTime,
        status: this.status,
        logSessionId: this.writer.getSessionId(),
        logFilePath: this.writer.getFilePath(),
        saved: false,
      },
      entries: this.entries,
    };
  }

  end(status: StartupLogSessionPayload['session']['status'] = 'completed'): void {
    this.status = status;
    this.endTime = Date.now();
    this.writer.end();
  }

  private emit(type: LoggerEventPayload['type'], text?: string, extra?: Partial<LoggerEventPayload>): void {
    this.entries.push(toIpcSafeValue({
      id: nextId(),
      type,
      text,
      timestamp: Date.now(),
      logSessionId: this.writer.getSessionId(),
      logFilePath: this.writer.getFilePath(),
      ...extra,
    }) as LoggerEventPayload);
  }

  private emitPartial(payload: Partial<LoggerEventPayload>): void {
    this.entries.push(toIpcSafeValue({
      id: payload.id || nextId(),
      type: payload.type || 'log',
      text: payload.text,
      timestamp: Date.now(),
      logSessionId: this.writer.getSessionId(),
      logFilePath: this.writer.getFilePath(),
      ...payload,
    }) as LoggerEventPayload);
  }

  setPrefix(text: string): void {
    this.prefix = text;
  }

  removePrefix(): void {
    this.prefix = '';
  }

  getPrefix(): string {
    return this.prefix;
  }

  loading(text: string, debug?: boolean): void { this.writer.append(text, 'WAIT'); this.emit('loading', text, { debug }); }
  forceStop(): void { this.emit('forceStop'); }
  success(text: string, debug?: boolean): void { this.writer.append(text, 'OK  '); this.emit('success', text, { debug }); }
  error(text: string, debug?: boolean): void { this.writer.append(text, 'ERR '); this.emit('error', text, { debug }); }
  warning(text: string, debug?: boolean): void { this.writer.append(text, 'WARN'); this.emit('warning', text, { debug }); }
  info(text: string, debug?: boolean): void { this.writer.append(text, 'INFO'); this.emit('info', text, { debug }); }
  log(text: string, debug?: boolean): void { this.writer.append(text, 'LOG '); this.emit('log', text, { debug }); }

  table(header: string[], data: string[][], debug?: boolean): void {
    this.writer.append(`${JSON.stringify(header)}${JSON.stringify(data)}`, 'TABL');
    this.emit('table', undefined, { header, data, debug });
  }

  registryResponse(response: unknown, debug?: boolean): void {
    const safeResponse = toIpcSafeValue(response);
    this.writer.append(safeJsonStringify(safeResponse), 'REG ');
    this.emit('registryResponse', undefined, { response: safeResponse, debug });
  }

  tree(treeData: unknown, debug?: boolean): void {
    const safeTreeData = toIpcSafeValue(treeData);
    this.writer.append(safeJsonStringify(safeTreeData), 'TREE');
    this.emit('tree', undefined, { treeData: safeTreeData, debug });
  }

  msgty(msgty: string, text: string, debug?: boolean): void {
    this.writer.append(text, msgty.padEnd(4).slice(0, 4));
    this.emit('msgty', text, { debug });
  }

  progressbar(format: string, glue: string): ILoggerProgressbar {
    return new StartupProgressbar(format, glue, this.emitPartial.bind(this));
  }

  multibar(_format: string, _glue: string): ILoggerMultibar {
    return new StartupMultibar(this.emitPartial.bind(this));
  }
}
