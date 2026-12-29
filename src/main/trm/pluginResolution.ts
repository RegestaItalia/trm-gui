import path from 'path';
import Module from 'node:module';

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function getAppRoot(): string {
  return path.resolve(__dirname, '..', '..', '..');
}

function getNodeModulePaths(from: string): string[] {
  return (Module as any)._nodeModulePaths(from) as string[];
}

export function configurePluginPeerResolution(): void {
  const appRoot = getAppRoot();
  const modulePaths = unique([
    ...getNodeModulePaths(appRoot),
    ...getNodeModulePaths(process.cwd()),
    ...(((process as any).mainModule?.paths as string[] | undefined) ?? []),
  ]);

  let mainModule = (process as any).mainModule as NodeJS.Module | undefined;
  if (!mainModule) {
    const filename = path.join(appRoot, 'dist', 'main', 'index.js');
    mainModule = new Module(filename) as NodeJS.Module;
    mainModule.filename = filename;
  }

  mainModule.paths = modulePaths;
  (process as any).mainModule = mainModule;
}
