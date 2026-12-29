import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function fixProtocolRegistryAsarPath(context) {
  const modulePath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
    'Contents',
    'Resources',
    'app.asar.unpacked',
    'node_modules',
    'protocol-registry',
    'src',
    'macos',
    'index.js',
  );
  const source = readFileSync(modulePath, 'utf8');
  const target = "join(__dirname, './defaultAppExist.sh')";
  const replacement =
    "join(__dirname.replace(/app\\.asar(?!\\.unpacked)/, 'app.asar.unpacked'), './defaultAppExist.sh')";
  const occurrences = source.split(target).length - 1;
  const adjustedOccurrences = source.split(replacement).length - 1;

  if (occurrences === 2 && adjustedOccurrences === 0) {
    writeFileSync(modulePath, source.replaceAll(target, replacement));
    console.log('Adjusted protocol-registry executable paths for ASAR packaging.');
    return;
  }

  if (occurrences === 0 && adjustedOccurrences === 2) {
    console.log('Protocol-registry executable paths are already adjusted for ASAR packaging.');
    return;
  }

  throw new Error(
    `Unexpected protocol-registry macOS executable paths in ${modulePath}: ` +
      `${occurrences} original and ${adjustedOccurrences} adjusted.`,
  );
}

function removeNonEnglishMacLocales(directory) {
  let removed = 0;

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const entryPath = path.join(directory, entry.name);
    if (entry.name.endsWith('.lproj')) {
      if (entry.name !== 'en.lproj' && !entry.name.startsWith('en_')) {
        rmSync(entryPath, { recursive: true, force: true });
        removed += 1;
      }
      continue;
    }

    removed += removeNonEnglishMacLocales(entryPath);
  }

  return removed;
}

// The DMG holds hidden files that Finder draws over the installer background when
// it is set to show them. Place them below the window. dmgbuild supports this with
// the "position" type, which electron-builder's configuration schema rejects, so it
// can't be set in package.json.
function moveHiddenDmgFilesOutOfView(context) {
  const { dmg } = context.packager.config;
  const hiddenFiles = ['.background.tiff', '.VolumeIcon.icns', '.DS_Store', '.fseventsd', '.Trashes'];
  dmg.contents = [
    ...dmg.contents.filter(({ type }) => type !== 'position'),
    ...hiddenFiles.map((name, index) => ({ x: 100 + index * 120, y: 900, type: 'position', path: name })),
  ];
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;

  fixProtocolRegistryAsarPath(context);
  moveHiddenDmgFilesOutOfView(context);
  const removed = removeNonEnglishMacLocales(context.appOutDir);
  console.log(`Removed ${removed} non-English macOS locale directories.`);
}
