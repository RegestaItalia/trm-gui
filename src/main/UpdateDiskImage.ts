import { execFile } from 'node:child_process';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HDIUTIL = '/usr/bin/hdiutil';
const TIMEOUT_MS = 30_000;

async function showUpdateSteps(volume: string): Promise<void> {
  const appName = (await readdir(volume)).find((name) => name.endsWith('.app'));
  if (!appName) throw new Error('The disk image does not contain an application.');

  // Taken from the update rather than from the running app, so that it always
  // matches the window layout of the disk image it is shown in.
  const background = await readFile(
    path.join(volume, appName, 'Contents', 'Resources', 'dmg', 'background-update.tiff'),
  );
  // Overwritten in place: Finder's window settings reference this exact file.
  await writeFile(path.join(volume, '.background.tiff'), background);
  await rm(path.join(volume, 'Copy command.txt'), { force: true });
}

/**
 * Mounts a downloaded macOS update with the installer window showing the update
 * steps instead of the first install ones: files downloaded by the app are not
 * quarantined. Changes go to a shadow file, so the disk image is left untouched.
 *
 * Returns the mounted volume, or null when the disk image should be opened as is.
 */
export async function mountUpdateDiskImage(diskImage: string): Promise<string | null> {
  const shadow = `${diskImage}.shadow`;
  let volume: string | undefined;
  try {
    await rm(shadow, { force: true });
    // The download was already verified against its SHA-512 checksum.
    const { stdout } = await execFileAsync(
      HDIUTIL,
      ['attach', diskImage, '-shadow', shadow, '-noautoopen', '-noverify', '-plist'],
      { timeout: TIMEOUT_MS },
    );
    volume = /<key>mount-point<\/key>\s*<string>([^<]+)<\/string>/.exec(stdout)?.[1];
    if (!volume) throw new Error('The disk image was not mounted.');
    await showUpdateSteps(volume);
    return volume;
  } catch (error) {
    console.warn('Unable to prepare the update disk image, opening it as is.', error);
    if (volume) {
      await execFileAsync(HDIUTIL, ['detach', volume, '-force'], { timeout: TIMEOUT_MS }).catch(() => undefined);
    }
    return null;
  }
}
