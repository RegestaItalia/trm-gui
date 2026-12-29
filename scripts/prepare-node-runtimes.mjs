import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const NODE_VERSION = '22.18.0';
const NODE_DIST_URL = `https://nodejs.org/dist/v${NODE_VERSION}`;
const root = process.cwd();
const runtimeRoot = path.join(root, '.node-runtime');
const versionFile = path.join(runtimeRoot, 'VERSION');
const macArmNodePath = path.join(runtimeRoot, 'mac-arm64', 'node');
const macX64NodePath = path.join(runtimeRoot, 'mac-x64', 'node');
const winNodePath = path.join(runtimeRoot, 'win-x64', 'node.exe');

function runtimesArePrepared() {
  return existsSync(versionFile)
    && readFileSync(versionFile, 'utf8').trim() === NODE_VERSION
    && existsSync(macArmNodePath)
    && existsSync(macX64NodePath)
    && existsSync(winNodePath);
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function verifyArchive(name, archive, checksums) {
  const expected = checksums
    .split(/\r?\n/)
    .map(line => line.trim().split(/\s+/))
    .find(([, filename]) => filename === name)?.[0];
  if (!expected) throw new Error(`No SHA-256 checksum found for ${name}.`);

  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== expected) {
    throw new Error(`SHA-256 verification failed for ${name}.`);
  }
}

function extractArchive(archivePath, destination) {
  mkdirSync(destination, { recursive: true });
  execFileSync('tar', ['-xf', archivePath, '-C', destination], { stdio: 'inherit' });
}

async function prepare() {
  if (runtimesArePrepared()) {
    console.log(`Node ${NODE_VERSION} runtimes are already prepared.`);
    return;
  }

  const archives = [
    {
      name: `node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
      stagedBinary: macArmNodePath,
      archiveRoot: `node-v${NODE_VERSION}-darwin-arm64`,
      binary: path.join(`node-v${NODE_VERSION}-darwin-arm64`, 'bin', 'node'),
      stageDirectory: path.dirname(macArmNodePath),
    },
    {
      name: `node-v${NODE_VERSION}-darwin-x64.tar.gz`,
      stagedBinary: macX64NodePath,
      archiveRoot: `node-v${NODE_VERSION}-darwin-x64`,
      binary: path.join(`node-v${NODE_VERSION}-darwin-x64`, 'bin', 'node'),
      stageDirectory: path.dirname(macX64NodePath),
    },
    {
      name: `node-v${NODE_VERSION}-win-x64.zip`,
      stagedBinary: winNodePath,
      archiveRoot: `node-v${NODE_VERSION}-win-x64`,
      binary: path.join(`node-v${NODE_VERSION}-win-x64`, 'node.exe'),
      stageDirectory: path.dirname(winNodePath),
    },
  ];

  const workDirectory = mkdtempSync(path.join(tmpdir(), 'trm-node-runtime-'));
  try {
    console.log(`Preparing official Node ${NODE_VERSION} runtimes...`);
    const checksums = (await download(`${NODE_DIST_URL}/SHASUMS256.txt`)).toString('utf8');
    rmSync(runtimeRoot, { recursive: true, force: true });

    for (const runtime of archives) {
      const archive = await download(`${NODE_DIST_URL}/${runtime.name}`);
      verifyArchive(runtime.name, archive, checksums);

      const archivePath = path.join(workDirectory, runtime.name);
      const extractionDirectory = path.join(workDirectory, `${runtime.name}-extracted`);
      writeFileSync(archivePath, archive);
      extractArchive(archivePath, extractionDirectory);

      mkdirSync(runtime.stageDirectory, { recursive: true });
      copyFileSync(path.join(extractionDirectory, runtime.binary), runtime.stagedBinary);
      copyFileSync(
        path.join(extractionDirectory, runtime.archiveRoot, 'LICENSE'),
        path.join(runtime.stageDirectory, 'LICENSE'),
      );
    }

    chmodSync(macArmNodePath, 0o755);
    chmodSync(macX64NodePath, 0o755);
    writeFileSync(versionFile, `${NODE_VERSION}\n`);
    console.log(`Prepared Node ${NODE_VERSION} for macOS ARM64, macOS x64, and Windows x64.`);
  } finally {
    rmSync(workDirectory, { recursive: true, force: true });
  }
}

await prepare();
