import { closeSync, existsSync, mkdirSync, openSync, writeSync } from 'fs';
import { randomUUID } from 'crypto';
import { join } from 'path';
import { getStackTrace } from 'get-stack-trace';
import { getLogFolder } from './logFolder';
import { markLogFileEnded, registerLogFile } from './LogFileSessions';

export class LogFileWriter {
  private readonly sessionId: string;
  private readonly filePath: string;
  /**
   * The file stays open for the whole session and every write goes through this descriptor, never
   * through the path: if the file is removed while the session runs, later writes can't recreate it
   * as a headerless fragment.
   */
  private fd: number | null;
  private ended = false;

  constructor() {
    const dir = getLogFolder();
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    this.sessionId = randomUUID();
    this.filePath = join(dir, `${this.sessionId}.txt`);
    this.fd = openSync(this.filePath, 'w');
    writeSync(this.fd, `*** STARTING LOG SESSION ID ${this.sessionId}, ${new Date().toISOString()} ***`);
    registerLogFile(this.sessionId, this.filePath, this);
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getFilePath(): string {
    return this.filePath;
  }

  append(text: string, type: string): void {
    if (this.ended || this.fd === null) return;
    writeSync(this.fd, `\n${this.getDebugString(text, type)}`);
  }

  end(): void {
    if (this.ended) return;
    this.close(`\n*** ENDING LOG SESSION ID ${this.sessionId}, ${new Date().toISOString()} ***`);
    markLogFileEnded(this.sessionId);
  }

  /**
   * Closes a session whose action is still running because the application is going away. The log is
   * kept (see `cleanupUnsavedLogFiles`): it is what explains the interrupted action. Later writes are
   * ignored.
   */
  interrupt(reason: string): void {
    if (this.ended) return;
    try {
      this.close(`\n*** LOG SESSION ID ${this.sessionId} INTERRUPTED, ${new Date().toISOString()}: ${reason} ***`);
    } catch {
      // best effort: the application is exiting
    }
  }

  private close(footer: string): void {
    this.ended = true;
    const fd = this.fd;
    if (fd === null) return;
    this.fd = null;
    try {
      writeSync(fd, footer);
    } finally {
      closeSync(fd);
    }
  }

  private getStackTraceString(): string {
    try {
      const stackTrace = getStackTrace();
      const frame = stackTrace[5];
      if (!frame?.fileName) return '';
      const match = /(trm-[^\\/]*)(?:\\{1,2}|\/{1,2})dist/gmi.exec(frame.fileName);
      if (!match) return '';
      const moduleName = match[1];
      return `[${moduleName}] ${frame.functionName} ${frame.lineNumber},${frame.columnNumber}`;
    } catch {
      return '';
    }
  }

  private getDebugString(text: string, type: string): string {
    const stackTrace = this.getStackTraceString();
    return `${type} ${new Date().toISOString()} ${stackTrace}   ${text}`;
  }
}
