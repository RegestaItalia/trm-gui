import { app } from 'electron';
import { fork, type ChildProcess } from 'child_process';
import { existsSync, readFileSync, readdirSync } from 'fs';
import os from 'os';
import path from 'path';
import type { BrowserWindow } from 'electron';
import type { ILogger, ILoggerMultibar, ILoggerProgressbar, ValueHelpContext, ValueHelpPage } from 'trm-commons';
import { GuiInquirer } from './GuiInquirer';
import { GuiLogger } from './GuiLogger';
import { toIpcSafeValue } from './ipcSafe';
import { setGuiInquirer } from './state';
import type {
  HostToWorkerMessage,
  WorkerInquirerRequest,
  WorkerRequest,
  WorkerResponse,
  WorkerToHostMessage,
} from './workerProtocol';
import type {
  CommandMetadata,
  CompareDashboardSystemResponse,
  ConnectSystemPayload,
  ConnectRegistryResponse,
  ConnectSystemResponse,
  DashboardData,
  DashboardDataOptions,
  RegistryAliasData,
  PackageDirtyEntriesData,
  PackageDirtyEntriesPayload,
  PackageChangelogPayload,
  PackageDiffData,
  PackageDiffPayload,
  SettingsData,
  SoftwareUpdateInfo,
  ApplicationInfo,
  SystemAliasData,
  RegistryContentData,
  RegistryManifestData,
  RegistryNamespaceData,
  RegistryNavigationResult,
  RegistryPackageInfoData,
  RegistryPackagePayload,
  RegistryLicenseData,
  RegistryReadmeData,
  RegistrySearchData,
  RegistrySearchPayload,
} from '../../shared/ipc-types';
import type { ExecuteCommandResponse } from '../../shared/ipc-types';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface ActiveUiContext {
  window: BrowserWindow;
  logger: ILogger;
  inquirer: GuiInquirer;
}

const SYSTEM_CONNECTION_CHECK_INTERVAL_MS = 10_000;
const VALUE_HELP_TIMEOUT_MS = 120_000;
const STDERR_TAIL_LIMIT = 8_000;

export class TrmWorkerHost {
  private child: ChildProcess | null = null;
  private requestId = 0;
  private pending = new Map<number, PendingRequest>();
  private pendingValueHelps = new Map<number, { resolve: (page: ValueHelpPage) => void; reject: (err: Error) => void; timeout: NodeJS.Timeout }>();
  private activeUi: ActiveUiContext | null = null;
  private activeProgressbar: ILoggerProgressbar | null = null;
  private activeProgressbars = new Map<string, ILoggerProgressbar>();
  private activeMultibars = new Map<string, ILoggerMultibar>();
  private activeMultibarBars = new Map<string, ILoggerProgressbar>();
  private systemConnected = false;
  private systemConnectionMonitor: NodeJS.Timeout | null = null;
  private systemHealthCheck: Promise<void> | null = null;
  private systemConnectionLostHandler: (() => void) | null = null;
  private runningCommand: string | null = null;

  setSystemConnectionLostHandler(handler: () => void): void {
    this.systemConnectionLostHandler = handler;
  }

  async initialize(window?: BrowserWindow, logger?: ILogger): Promise<void> {
    if (!window || !logger) {
      await this.request<void>('initialize');
      return;
    }

    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      await this.request<void>('initialize');
    } finally {
      this.activeUi = null;
    }
  }

  async getSoftwareUpdate(): Promise<SoftwareUpdateInfo> {
    return this.request<SoftwareUpdateInfo>('getSoftwareUpdate');
  }

  async getApplicationInfo(): Promise<ApplicationInfo> {
    return this.request<ApplicationInfo>('getApplicationInfo');
  }

  async refreshSoftwareUpdate(): Promise<SoftwareUpdateInfo> {
    return this.request<SoftwareUpdateInfo>('refreshSoftwareUpdate');
  }

  async getRegistryAliasCount(): Promise<number> {
    return this.request<number>('getRegistryAliasCount');
  }

  async getCommandMetadata(): Promise<CommandMetadata[]> {
    return this.request<CommandMetadata[]>('getCommandMetadata');
  }

  async getSettings(): Promise<SettingsData> {
    return this.request<SettingsData>('getSettings');
  }

  async getSystemAliases(): Promise<SystemAliasData[]> {
    return this.request<SystemAliasData[]>('getSystemAliases');
  }

  async getRegistryAliases(): Promise<RegistryAliasData[]> {
    return this.request<RegistryAliasData[]>('getRegistryAliases');
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.request<void>('setSetting', { key, value });
  }

  async connectSystem(window: BrowserWindow, logger: GuiLogger, alias?: string): Promise<ConnectSystemResponse> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      const result = await this.request<ConnectSystemResponse>('connectSystem', alias ? { alias } : undefined);
      if (result.success) {
        this.systemConnected = true;
        this.startSystemConnectionMonitor();
      }
      return result;
    } finally {
      this.activeUi = null;
    }
  }

  async disconnectSystem(): Promise<void> {
    this.systemConnected = false;
    this.stopSystemConnectionMonitor();
    await this.request<void>('disconnectSystem').catch(() => undefined);
  }

  async connectRegistry(window: BrowserWindow, logger: GuiLogger, alias?: string): Promise<ConnectRegistryResponse> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<ConnectRegistryResponse>('connectRegistry', alias ? { alias } : undefined);
    } finally {
      this.activeUi = null;
    }
  }

  async loginRegistry(window: BrowserWindow, logger: GuiLogger): Promise<ConnectRegistryResponse> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<ConnectRegistryResponse>('loginRegistry', { authData: {} });
    } finally {
      this.activeUi = null;
    }
  }

  async logoutRegistry(): Promise<void> {
    return await this.request<void>('logoutRegistry');
  }

  async disconnectRegistry(): Promise<void> {
    await this.request<void>('disconnectRegistry').catch(() => undefined);
  }

  async getDashboardData(options: DashboardDataOptions = {}, window?: BrowserWindow, logger?: GuiLogger): Promise<DashboardData> {
    if (!window || !logger) {
      return this.request<DashboardData>('getDashboardData', options);
    }

    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<DashboardData>('getDashboardData', options);
    } finally {
      this.activeUi = null;
    }
  }

  async compareDashboardSystem(window: BrowserWindow, logger: GuiLogger): Promise<CompareDashboardSystemResponse> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<CompareDashboardSystemResponse>('compareDashboardSystem');
    } finally {
      this.activeUi = null;
    }
  }

  async getPackageDirtyEntries(
    payload: PackageDirtyEntriesPayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<PackageDirtyEntriesData> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<PackageDirtyEntriesData>('getPackageDirtyEntries', payload);
    } finally {
      this.activeUi = null;
    }
  }

  async getPackageDiff(
    payload: PackageDiffPayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<PackageDiffData> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<PackageDiffData>('getPackageDiff', payload);
    } finally {
      this.activeUi = null;
    }
  }

  /** Cancels a running comparison: its getPackageDiff() resolves as cancelled. */
  async cancelPackageDiff(payload: PackageDiffPayload): Promise<void> {
    await this.request<void>('cancelPackageDiff', payload);
  }

  async changelog(payload: PackageChangelogPayload): Promise<string> {
    return this.request<string>('changelog', payload);
  }

  async registrySearch(
    payload: RegistrySearchPayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistrySearchData>> {
    return this.requestWithUi('registrySearch', payload, window, logger);
  }

  async registryPackageInfo(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryPackageInfoData>> {
    return this.requestWithUi('registryPackageInfo', payload, window, logger);
  }

  async registryReadme(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryReadmeData>> {
    return this.requestWithUi('registryReadme', payload, window, logger);
  }

  async registryLicense(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryLicenseData>> {
    return this.requestWithUi('registryLicense', payload, window, logger);
  }

  async registryManifest(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryManifestData>> {
    return this.requestWithUi('registryManifest', payload, window, logger);
  }

  async registryNamespace(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryNamespaceData>> {
    return this.requestWithUi('registryNamespace', payload, window, logger);
  }

  async registryContent(
    payload: RegistryPackagePayload,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<RegistryNavigationResult<RegistryContentData>> {
    return this.requestWithUi('registryContent', payload, window, logger);
  }

  async executeCommand(
    window: BrowserWindow,
    logger: GuiLogger,
    command: string,
    args: Record<string, unknown>,
  ): Promise<ExecuteCommandResponse> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    this.runningCommand = command;
    try {
      return await this.request<ExecuteCommandResponse>('executeCommand', { command, args });
    } finally {
      this.activeUi = null;
      this.runningCommand = null;
    }
  }

  /**
   * The trm-client command (TRM client action) the worker is running, if any. Such an action can change
   * SAP-system data and can't be cancelled: stopping the worker interrupts it without its rollback.
   */
  getRunningCommand(): string | null {
    return this.runningCommand;
  }

  async shutdown(): Promise<void> {
    this.systemConnected = false;
    this.stopSystemConnectionMonitor();
    await this.request<void>('shutdown').catch(() => undefined);
    this.child = null;
  }

  private getWorkerPath(): string {
    if (app.isPackaged) {
      return path.join(
        process.resourcesPath,
        'app.asar.unpacked',
        'dist',
        'main',
        'trm',
        'TrmNodeWorker.js',
      );
    }
    return path.join(__dirname, 'TrmNodeWorker.js');
  }

  private getNodeExecPath(): string {
    if (app.isPackaged) {
      const configuredPath = process.env.TRM_NODE_PATH;
      const bundledPath = path.join(
        process.resourcesPath,
        'node-runtime',
        process.platform === 'win32' ? 'node.exe' : 'node',
      );
      const nodePath = configuredPath || bundledPath;

      if (!existsSync(nodePath)) {
        throw new Error(`TRM Node worker runtime was not found at "${nodePath}".`);
      }
      return nodePath;
    }

    return process.env.TRM_NODE_PATH || process.env.npm_node_execpath || 'node';
  }

  private getPackagedWorkerPath(nodeExecPath: string): string | undefined {
    if (!app.isPackaged) return process.env.PATH;

    const inheritedPath = process.env.PATH || process.env.Path || '';
    const candidates = [
      path.dirname(nodeExecPath),
      ...(process.platform !== 'win32'
        ? ['/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
        : []),
      ...(process.platform === 'darwin'
        ? [
          '/opt/homebrew/bin',
          path.join(os.homedir(), '.volta', 'bin'),
          path.join(os.homedir(), '.fnm', 'aliases', 'default', 'bin'),
          path.join(os.homedir(), 'Library', 'Application Support', 'fnm', 'aliases', 'default', 'bin'),
          ...this.getNvmNodeBinPaths(path.join(os.homedir(), '.nvm', 'versions', 'node')),
        ]
        : []),
      ...(process.platform === 'win32'
        ? [
          process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'nodejs') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs') : '',
          process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
          process.env.NVM_HOME || '',
        ]
        : []),
      ...inheritedPath.split(path.delimiter),
    ];

    return [...new Set(candidates.filter(candidate => candidate && existsSync(candidate)))]
      .join(path.delimiter);
  }

  private getNvmNodeBinPaths(nvmVersionsPath: string): string[] {
    if (!existsSync(nvmVersionsPath)) return [];
    try {
      return readdirSync(nvmVersionsPath)
        .map(version => path.join(nvmVersionsPath, version, 'bin'))
        .filter(existsSync);
    } catch {
      return [];
    }
  }

  private getRegistryPackageName(): string | undefined {
    if (!app.isPackaged) {
      return process.env.TRM_GUI_REGISTRY_PACKAGE_NAME;
    }

    try {
      const appPackage = JSON.parse(
        readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8'),
      ) as { trmRegistryPackageName?: unknown };
      const packageName = appPackage.trmRegistryPackageName;
      return typeof packageName === 'string' && packageName.trim()
        ? packageName.trim()
        : undefined;
    } catch {
      return undefined;
    }
  }

  private ensureChild(): ChildProcess {
    if (this.child?.connected) return this.child;

    // SAP RFC native calls must run in a normal Node process, not Electron main.
    // See docs/rfc-worker-boundary.md before routing TRM core work elsewhere.
    const nodeExecPath = this.getNodeExecPath();
    const child = fork(this.getWorkerPath(), {
      execPath: nodeExecPath,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        PATH: this.getPackagedWorkerPath(nodeExecPath),
        ELECTRON_RUN_AS_NODE: undefined,
        TRM_GUI_VERSION: app.getVersion(),
        TRM_GUI_REGISTRY_PACKAGE_NAME: this.getRegistryPackageName(),
      },
    });

    // Keep the tail of stderr: in a packaged app (notably on Windows) there is no
    // console, so this is the only place a startup crash reason survives.
    let stderrTail = '';
    let lastFatal: string | undefined;
    const rejectAll = (error: Error) => {
      this.pending.forEach((pending) => pending.reject(error));
      this.pending.clear();
    };

    child.stdout?.on('data', (chunk) => process.stdout.write(`[trm-worker] ${chunk}`));
    child.stderr?.on('data', (chunk) => {
      process.stderr.write(`[trm-worker] ${chunk}`);
      stderrTail = (stderrTail + String(chunk)).slice(-STDERR_TAIL_LIMIT);
    });
    child.on('message', (message: WorkerToHostMessage) => {
      if ('type' in message && message.type === 'fatal') lastFatal = message.error;
      this.handleMessage(message);
    });
    child.on('error', (err) => {
      rejectAll(new Error(`TRM worker could not be started with "${nodeExecPath}": ${err.message}`));
      if (this.child === child) this.child = null;
    });
    child.on('exit', (code, signal) => {
      const details = (lastFatal || stderrTail).trim();
      const error = new Error(
        `TRM worker exited (${signal || (code ?? 'unknown')})${details ? `:\n${details}` : ''}`,
      );
      if (code !== 0) console.error(`[trm-worker] ${error.message}`);
      rejectAll(error);
      if (this.child === child) this.child = null;
    });

    this.child = child;
    return child;
  }

  /** Runs a worker primitive with the action's logger (and inquirer) attached, like the other primitives. */
  private async requestWithUi<T>(
    method: WorkerRequest['method'],
    params: unknown,
    window: BrowserWindow,
    logger: GuiLogger,
  ): Promise<T> {
    const inquirer = new GuiInquirer(window);
    setGuiInquirer(inquirer);
    this.activeUi = { window, logger, inquirer };
    try {
      return await this.request<T>(method, params);
    } finally {
      this.activeUi = null;
    }
  }

  private request<T>(method: WorkerRequest['method'], params?: unknown): Promise<T> {
    if (method !== 'checkSystemConnection' && this.systemHealthCheck) {
      return this.systemHealthCheck.then(() => this.sendRequest<T>(method, params));
    }
    return this.sendRequest<T>(method, params);
  }

  private sendRequest<T>(method: WorkerRequest['method'], params?: unknown): Promise<T> {
    const child = this.ensureChild();
    const id = ++this.requestId;
    const message: HostToWorkerMessage = { id, method, params };

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
      });
      child.send(message);
    });
  }

  private startSystemConnectionMonitor(): void {
    this.stopSystemConnectionMonitor();
    this.systemConnectionMonitor = setInterval(() => {
      this.startSystemHealthCheckIfIdle();
    }, SYSTEM_CONNECTION_CHECK_INTERVAL_MS);
  }

  private stopSystemConnectionMonitor(): void {
    if (!this.systemConnectionMonitor) return;
    clearInterval(this.systemConnectionMonitor);
    this.systemConnectionMonitor = null;
  }

  private startSystemHealthCheckIfIdle(): void {
    if (!this.systemConnected || this.systemHealthCheck || this.pending.size > 0) return;

    const healthCheck = this.performSystemHealthCheck();
    this.systemHealthCheck = healthCheck;
    void healthCheck.finally(() => {
      if (this.systemHealthCheck === healthCheck) {
        this.systemHealthCheck = null;
      }
    }).catch((err: unknown) => {
      console.error('[trm-worker] SAP connection health check failed:', err);
    });
  }

  private async performSystemHealthCheck(): Promise<void> {
    const connected = await this.sendRequest<boolean>('checkSystemConnection').catch(() => false);
    if (connected || !this.systemConnected) return;

    this.systemConnected = false;
    this.stopSystemConnectionMonitor();
    const disconnectRequest = this.child?.connected
      ? this.sendRequest<void>('disconnectSystem').catch(() => undefined)
      : Promise.resolve();
    this.systemConnectionLostHandler?.();
    await disconnectRequest;
  }

  private handleMessage(message: WorkerToHostMessage): void {
    if ('type' in message) {
      if (message.type === 'logger') {
        this.handleLoggerMessage(message.method, message.args);
        return;
      }
      if (message.type === 'inquirer-request') {
        void this.handleInquirerRequest(message);
        return;
      }
      if (message.type === 'value-help-response') {
        const pendingValueHelp = this.pendingValueHelps.get(message.id);
        if (!pendingValueHelp) return;
        clearTimeout(pendingValueHelp.timeout);
        this.pendingValueHelps.delete(message.id);
        if (message.success && message.result) {
          pendingValueHelp.resolve(message.result);
        } else {
          pendingValueHelp.reject(new Error(message.error || 'Value help request failed'));
        }
        return;
      }
      if (message.type === 'inquirer-prefix') {
        if (message.action === 'set') {
          this.activeUi?.inquirer.setPrefix(message.prefix);
        } else {
          this.activeUi?.inquirer.removePrefix();
        }
        return;
      }
      if (message.type === 'fatal') {
        const error = new Error(message.error);
        this.pending.forEach((pending) => pending.reject(error));
        this.pending.clear();
        this.activeUi?.logger.error(message.error);
        return;
      }
    }

    const response = message as WorkerResponse;
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);

    if (response.success) {
      pending.resolve(response.result);
    } else {
      pending.reject(new Error(response.error || 'TRM worker request failed'));
    }
  }

  private handleLoggerMessage(method: string, args: unknown[]): void {
    const logger = this.activeUi?.logger;
    if (!logger) return;

    const safeArgs = toIpcSafeValue(args) as unknown[];
    if (method === 'progressbar') {
      const [idOrFormat, formatOrGlue, maybeGlue] = safeArgs;
      const hasId = safeArgs.length >= 3;
      const id = hasId ? String(idOrFormat) : 'default';
      const format = hasId ? formatOrGlue : idOrFormat;
      const glue = hasId ? maybeGlue : formatOrGlue;
      const progressbar = logger.progressbar(String(format ?? ''), String(glue ?? ''));
      this.activeProgressbars.set(id, progressbar);
      this.activeProgressbar = progressbar;
      return;
    }
    if (method === 'progressbarStart') {
      const [idOrTotal, totalOrStartValue, startValueOrPayload, maybePayload] = safeArgs;
      const hasId = safeArgs.length >= 4;
      const progressbar = hasId ? this.activeProgressbars.get(String(idOrTotal)) : this.activeProgressbar;
      const total = hasId ? totalOrStartValue : idOrTotal;
      const startValue = hasId ? startValueOrPayload : totalOrStartValue;
      const payload = hasId ? maybePayload : startValueOrPayload;
      progressbar?.start(Number(total), Number(startValue), payload);
      return;
    }
    if (method === 'progressbarUpdate') {
      const [idOrCurrent, currentOrPayload, maybePayload] = safeArgs;
      const hasId = safeArgs.length >= 3;
      const progressbar = hasId ? this.activeProgressbars.get(String(idOrCurrent)) : this.activeProgressbar;
      const current = hasId ? currentOrPayload : idOrCurrent;
      const payload = hasId ? maybePayload : currentOrPayload;
      progressbar?.update(Number(current), payload);
      return;
    }
    if (method === 'progressbarStop') {
      const [id] = safeArgs;
      const progressbar = id !== undefined ? this.activeProgressbars.get(String(id)) : this.activeProgressbar;
      progressbar?.stop();
      if (id !== undefined) {
        this.activeProgressbars.delete(String(id));
      }
      if (!id || progressbar === this.activeProgressbar) this.activeProgressbar = null;
      return;
    }
    if (method === 'multibar') {
      const [idOrFormat, formatOrGlue, maybeGlue] = safeArgs;
      const hasId = safeArgs.length >= 3;
      const id = hasId ? String(idOrFormat) : 'default';
      const format = hasId ? formatOrGlue : idOrFormat;
      const glue = hasId ? maybeGlue : formatOrGlue;
      this.activeMultibars.set(id, logger.multibar(String(format ?? ''), String(glue ?? '')));
      return;
    }
    if (method === 'multibarCreate') {
      const [multibarId, barId, total, startValue, payload] = safeArgs;
      const multibar = this.activeMultibars.get(String(multibarId));
      const progressbar = multibar?.create(Number(total), Number(startValue), payload);
      if (progressbar) this.activeMultibarBars.set(`${multibarId}:${barId}`, progressbar);
      return;
    }
    if (method === 'multibarStart') {
      const [multibarId, barId, total, startValue, payload] = safeArgs;
      this.activeMultibarBars.get(`${multibarId}:${barId}`)?.start(Number(total), Number(startValue), payload);
      return;
    }
    if (method === 'multibarUpdate') {
      const [multibarId, barId, current, payload] = safeArgs;
      this.activeMultibarBars.get(`${multibarId}:${barId}`)?.update(Number(current), payload);
      return;
    }
    if (method === 'multibarBarStop') {
      const [multibarId, barId] = safeArgs;
      const key = `${multibarId}:${barId}`;
      this.activeMultibarBars.get(key)?.stop();
      this.activeMultibarBars.delete(key);
      return;
    }
    if (method === 'multibarStop') {
      const [id] = safeArgs;
      const multibarId = String(id ?? 'default');
      this.activeMultibars.get(multibarId)?.stop();
      this.activeMultibars.delete(multibarId);
      for (const key of [...this.activeMultibarBars.keys()]) {
        if (key.startsWith(`${multibarId}:`)) this.activeMultibarBars.delete(key);
      }
      return;
    }

    const target = logger as unknown as Record<string, (...methodArgs: unknown[]) => unknown>;
    const fn = target[method];
    if (typeof fn === 'function') {
      fn.apply(logger, safeArgs);
    }
  }

  requestValueHelp(valueHelpId: string, ctx: ValueHelpContext): Promise<ValueHelpPage> {
    const child = this.child;
    if (!child?.connected) {
      return Promise.reject(new Error('TRM worker is not running'));
    }
    const id = ++this.requestId;
    return new Promise<ValueHelpPage>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingValueHelps.delete(id);
        reject(new Error('Value help request timed out'));
      }, VALUE_HELP_TIMEOUT_MS);
      this.pendingValueHelps.set(id, { resolve, reject, timeout });
      child.send({ type: 'value-help-request', id, valueHelpId, ctx } satisfies HostToWorkerMessage);
    });
  }

  private async handleInquirerRequest(message: WorkerInquirerRequest): Promise<void> {
    const child = this.child;
    const inquirer = this.activeUi?.inquirer;
    if (!child || !inquirer) return;

    try {
      const result = await inquirer.prompt(message.question);
      child.send({ type: 'inquirer-response', id: message.id, success: true, result } satisfies HostToWorkerMessage);
    } catch (err: unknown) {
      child.send({
        type: 'inquirer-response',
        id: message.id,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      } satisfies HostToWorkerMessage);
    }
  }
}

let workerHost: TrmWorkerHost | null = null;

export function getTrmWorkerHost(): TrmWorkerHost {
  workerHost ??= new TrmWorkerHost();
  return workerHost;
}
