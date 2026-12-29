import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';

function getRoamingPath(): string {
  return process.env.APPDATA
    || (process.platform === 'darwin'
      ? `${process.env.HOME}/Library/Preferences`
      : `${process.env.HOME}/.local/share`);
}

export function getLogFolder(): string {
  const dir = join(getRoamingPath(), 'trm', 'logs');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}
