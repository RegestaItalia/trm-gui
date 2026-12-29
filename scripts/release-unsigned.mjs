import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outputDir = path.join(root, 'release');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

// Always start with an empty release directory so stale or partial artifacts
// cannot be mistaken for output from the current run.
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

function run(command, args, env = process.env) {
  execFileSync(command, args, { cwd: root, env, stdio: 'inherit' });
}

function findArtifacts(extension, expectedCount) {
  const artifacts = readdirSync(outputDir)
    .filter((name) => name.endsWith(extension))
    .sort();
  if (artifacts.length !== expectedCount) {
    throw new Error(`Expected ${expectedCount} ${extension} installer(s), found ${artifacts.length}.`);
  }
  return artifacts;
}

//run('npm', ['run', 'icons:build']);
run('npm', ['run', 'runtime:prepare']);
run('npm', ['run', 'build']);

const unsignedEnvironment = {
  ...process.env,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
};
const outputOption = `--config.directories.output=${outputDir}`;
const registryPackageOption = (packageName) =>
  `--config.extraMetadata.trmRegistryPackageName=${packageName}`;

// Build macOS disk images sequentially: concurrent hdiutil APFS jobs can
// collide when electron-builder is given both architectures at once.
run(npx, [
  'electron-builder',
  '--mac',
  'dmg',
  '--arm64',
  '--publish',
  'never',
  outputOption,
  registryPackageOption('trm-gui-macos-arm64'),
], unsignedEnvironment);
run(npx, [
  'electron-builder',
  '--mac',
  'dmg',
  '--x64',
  '--publish',
  'never',
  outputOption,
  registryPackageOption('trm-gui-macos-x64'),
], unsignedEnvironment);
run(npx, [
  'electron-builder',
  '--win',
  'nsis',
  '--x64',
  '--publish',
  'never',
  outputOption,
  registryPackageOption('trm-gui-win-x64'),
], unsignedEnvironment);

const artifacts = [
  ...findArtifacts('.dmg', 2),
  ...findArtifacts('.exe', 1),
];
for (const artifact of artifacts) {
  console.log(`Created ${path.join('release', artifact)}`);
}
