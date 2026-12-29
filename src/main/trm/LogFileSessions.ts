import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'fs';
import { dirname, join } from 'path';
import { getLogFolder } from './logFolder';

/**
 * Every log session is registered here as "unsaved" and removed when the application closes, unless
 * the user saves it from the Logs page (`markLogFileSaved`).
 *
 * A session that is still open when the application goes away belongs to an action that was
 * interrupted (app quit, signal, crash, kill): its log is the only record of what that action did, so
 * it is never removed. It is closed with an interruption marker and kept, like a saved log.
 */
interface ManagedLogFile {
  sessionId: string;
  filePath: string;
  /** Process that writes the session. Missing in manifests written by older versions. */
  pid?: number;
  /** The session has not ended yet: its action is (or was, if `pid` is gone) still running. */
  active?: boolean;
}

/** A session that is still being written by this process. */
export interface InterruptibleLogFile {
  interrupt(reason: string): void;
}

const manifestPath = join(getLogFolder(), '.trm-gui-logs.json');
const openSessions = new Map<string, InterruptibleLogFile>();

function readManifest(): ManagedLogFile[] {
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8')) as ManagedLogFile[];
  } catch {
    return [];
  }
}

function writeManifest(files: ManagedLogFile[]): void {
  const dir = dirname(manifestPath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(files, null, 2));
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    return (err as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

/** Appends without ever creating the file: a removed log must not come back as a headerless fragment. */
function appendToExistingFile(filePath: string, text: string): void {
  let fd: number;
  try {
    fd = openSync(filePath, 'r+');
  } catch {
    return;
  }
  try {
    writeSync(fd, text, fstatSync(fd).size);
  } finally {
    closeSync(fd);
  }
}

export function registerLogFile(sessionId: string, filePath: string, writer: InterruptibleLogFile): void {
  openSessions.set(sessionId, writer);
  const files = readManifest().filter(file => file.sessionId !== sessionId);
  files.push({ sessionId, filePath, pid: process.pid, active: true });
  writeManifest(files);
}

/** The session ended normally: its log is unsaved again, removed on close unless the user saves it. */
export function markLogFileEnded(sessionId: string): void {
  openSessions.delete(sessionId);
  const files = readManifest();
  const file = files.find(item => item.sessionId === sessionId);
  if (!file) return; // saved in the meantime
  file.active = false;
  writeManifest(files);
}

export function markLogFileSaved(sessionId: string): boolean {
  const files = readManifest();
  const nextFiles = files.filter(item => item.sessionId !== sessionId);
  if (nextFiles.length === files.length) return false;
  writeManifest(nextFiles);
  return true;
}

/**
 * Removes the unsaved logs of ended sessions. Sessions still open in this process are interrupted
 * (closed with `interruptReason`) and kept. Sessions left active by a previous process that no longer
 * runs are kept with a marker; sessions of another running instance are left alone.
 */
export function cleanupUnsavedLogFiles(interruptReason = 'the application closed while the action was running'): void {
  for (const [sessionId, writer] of [...openSessions]) {
    openSessions.delete(sessionId);
    writer.interrupt(interruptReason);
  }

  const remaining: ManagedLogFile[] = [];
  for (const file of readManifest()) {
    try {
      if (file.pid !== undefined && file.pid !== process.pid && isProcessAlive(file.pid)) {
        remaining.push(file);
        continue;
      }
      if (file.active) {
        if (file.pid !== process.pid) {
          appendToExistingFile(
            file.filePath,
            `\n*** LOG SESSION ID ${file.sessionId} INTERRUPTED: the application was terminated while the action was running (detected ${new Date().toISOString()}) ***`,
          );
        }
        continue;
      }
      if (existsSync(file.filePath)) rmSync(file.filePath, { force: true });
    } catch {
      // best-effort cleanup on shutdown/startup
    }
  }
  writeManifest(remaining);
}
