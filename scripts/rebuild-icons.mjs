import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const sourceIcons = {
  icns: path.join(root, 'icons', 'macos.png'),
  ico: path.join(root, 'icons', 'win.png'),
};
const temporaryOutput = path.join(root, 'build', '.icon-build');

if (process.platform !== 'darwin') {
  throw new Error('Icon rebuilding is run on macOS, where both the macOS and Windows icon formats are generated.');
}

const appBuilder = path.join(
  root,
  'node_modules',
  'app-builder-bin',
  'mac',
  process.arch === 'arm64' ? 'app-builder_arm64' : 'app-builder_amd64',
);

for (const source of Object.values(sourceIcons)) {
  if (!existsSync(source)) throw new Error(`Missing icon source: ${source}`);
}

function buildIcon(format, input, destination) {
  const output = path.join(temporaryOutput, format);
  execFileSync(appBuilder, [
    'icon',
    '--format', format,
    '--root', root,
    '--out', output,
    '--input', input,
  ], { stdio: 'inherit' });
  copyFileSync(path.join(output, `icon.${format}`), destination);
}

rmSync(temporaryOutput, { recursive: true, force: true });
mkdirSync(temporaryOutput, { recursive: true });

try {
  buildIcon('icns', sourceIcons.icns, path.join(root, 'build', 'icon.icns'));
  buildIcon('ico', sourceIcons.ico, path.join(root, 'build', 'icon.ico'));
  console.log('Rebuilt build/icon.icns and build/icon.ico.');
} finally {
  rmSync(temporaryOutput, { recursive: true, force: true });
}
