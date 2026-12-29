import { app, dialog, shell, type BrowserWindow } from 'electron';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createWriteStream, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getRoamingPath } from 'trm-client';
import { IPC_CHANNELS, type SoftwareUpdateDownloadProgress, type SoftwareUpdateDownloadResult } from '../shared/ipc-types';
import { getTrmWorkerHost } from './trm/TrmWorkerHost';
import { mountUpdateDiskImage } from './UpdateDiskImage';

function publishProgress(window: BrowserWindow, transferred: number, total: number): void {
  const progress: SoftwareUpdateDownloadProgress = {
    percent: total > 0 ? (transferred / total) * 100 : 0,
    transferred,
    total,
  };
  if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.SOFTWARE_UPDATE_PROGRESS, progress);
}

function defaultFileName(version?: string): string {
  const extension = process.platform === 'win32' ? 'exe' : 'dmg';
  const safeVersion = (version || 'update').replace(/[^a-zA-Z0-9._-]/g, '-');
  return `TRM-GUI-${safeVersion}.${extension}`;
}

function expectedSha512(checksum?: string): Buffer {
  const encoded = checksum?.trim();
  if (!encoded) throw new Error('The update registry response does not include a checksum.');

  const digest = Buffer.from(encoded, 'base64');
  if (digest.length !== 64 || digest.toString('base64') !== encoded) {
    throw new Error('The update registry response contains an invalid SHA-512 checksum.');
  }
  return digest;
}

function softwareUpdateDirectory(): string {
  return path.join(getRoamingPath(), 'trm', '.trm-gui-updates');
}

export function cleanupSoftwareUpdateDirectory(): void {
  try {
    rmSync(softwareUpdateDirectory(), {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  } catch {
    // A just-finished Windows installer may briefly retain a lock. Cleanup is
    // best-effort housekeeping and must never prevent TRM GUI from starting.
  }
}

export async function downloadSoftwareUpdate(window: BrowserWindow): Promise<SoftwareUpdateDownloadResult> {
  // Refresh immediately before downloading so the worker supplies a current short-lived link.
  const update = await getTrmWorkerHost().refreshSoftwareUpdate();
  if (!update.updateAvailable || !update.downloadLink) {
    throw new Error('No downloadable software update is available.');
  }

  const expectedDigest = expectedSha512(update.checksum);
  const updateDirectory = softwareUpdateDirectory();
  const destination = path.join(updateDirectory, defaultFileName(update.latestVersion));
  const partialDestination = `${destination}.part`;
  mkdirSync(updateDirectory, { recursive: true });
  rmSync(partialDestination, { force: true });
  rmSync(destination, { force: true });

  try {
    const response = await fetch(update.downloadLink);
    if (!response.ok || !response.body) {
      throw new Error(`Unable to download the update (${response.status} ${response.statusText}).`);
    }

    const total = Number(response.headers.get('content-length')) || 0;
    let transferred = 0;
    const sha512 = createHash('sha512');
    const stream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
    const verifier = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sha512.update(chunk);
        transferred += chunk.length;
        publishProgress(window, transferred, total);
        callback(null, chunk);
      },
    });

    await pipeline(stream, verifier, createWriteStream(partialDestination));
    const downloadedDigest = sha512.digest();
    if (!timingSafeEqual(downloadedDigest, expectedDigest)) {
      throw new Error('The downloaded update failed SHA-512 checksum verification.');
    }

    renameSync(partialDestination, destination);
    publishProgress(window, transferred, total || transferred);

    const { response: selectedButton } = await dialog.showMessageBox(window, {
      type: 'info',
      title: 'TRM GUI update',
      message: 'To continue the update, TRM GUI will be closed.',
      buttons: ['OK', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (selectedButton !== 0) return { cancelled: true };

    // Falls back to the disk image itself, which shows the first install steps.
    const mountedUpdate = process.platform === 'darwin' ? await mountUpdateDiskImage(destination) : null;
    const openError = await shell.openPath(mountedUpdate ?? destination);
    if (openError) throw new Error(`Unable to open the downloaded update: ${openError}`);

    // Quit only after the operating system has accepted the installer/disk image.
    app.quit();
    return { cancelled: false };
  } catch (error) {
    rmSync(partialDestination, { force: true });
    throw error;
  }
}
