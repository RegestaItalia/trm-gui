import { Inquirer as CommonsInquirer, Logger as CommonsLogger } from 'trm-commons';
import type { ILogger, ILoggerMultibar, ILoggerProgressbar, ValueHelp } from 'trm-commons';
import { AbstractCommand, commands, connect, getClientNodeDependencies, getClientVersion, getNodeRfcPackage, GlobalContext, pickRegistry, Ping, RegistryAlias, SystemAlias, runCommandHandler } from 'trm-client';
import * as Commons from 'trm-commons';
import * as Core from 'trm-core';
import { configurePluginPeerResolution } from './pluginResolution';
import { installRegistryConnectTimeout } from './registryConnectTimeout';
import type {
  HostToWorkerMessage,
  WorkerDashboardData,
  WorkerCompareDashboardSystemResult,
  WorkerInquirerResponse,
  WorkerValueHelpRequest,
  WorkerPackageDirtyEntriesData,
  WorkerPackageDiffData,
  WorkerRequest,
  WorkerToHostMessage,
} from './workerProtocol';
import type { ApplicationInfo, CommandMetadata, ConnectRegistryPayload, ConnectRegistryResponse, ConnectSystemPayload, DashboardDataOptions, PackageChangelogPayload, PackageDiffPayload, PackageDirtyEntriesPayload, RegistryContentData, RegistryMaintainerData, RegistryManifestData, RegistryNamespaceData, RegistryNavigationResult, RegistryPackageInfoData, RegistryPackagePayload, RegistryLicenseData, RegistryReadmeData, RegistrySearchData, RegistrySearchPayload, SettingsData, SoftwareUpdateInfo, SystemPackageUpdateType } from '../../shared/ipc-types';
import { Message } from 'trm-registry-types';
import type { Maintainer as RegistryMaintainer, PackageInfo as RegistryPackageInfo, Search as RegistrySearch } from 'trm-registry-types';
import { releaseDiffKey, type ReleaseDiffProgressPayload } from '../../shared/releaseDiff';
import { readFileSync, statSync } from 'fs';
import { isAbsolute, join } from 'path';
import { diff as semverDiff, gt as isSemverGreater, ltr as isSemverBelowRange, rcompare, satisfies, subset, valid as validSemver, validRange } from 'semver';

let requestId = 0;
let initialized = false;
let initializePromise: Promise<void> | undefined;
let packages: Core.TrmPackage[] | undefined;
let dashboardData: WorkerDashboardData | undefined;
// Dashboard rows include local (file system registry) packages only when the user asks for it.
let dashboardIncludeLocals = false;
let systemInfo: { type?: string; name?: string; user?: string, client?: string, alias?: string } = {};
let selectedRegistry: { index: number, aliasName?: string, messages?: Message[] } | undefined;
type DashboardPackageData = NonNullable<WorkerDashboardData['packages']>[number];
const currentGuiVersion = process.env.TRM_GUI_VERSION || '0.0.0';
let softwareUpdate: SoftwareUpdateInfo = {
  currentVersion: currentGuiVersion,
  isLatest: false,
  updateAvailable: false,
};
let applicationInfo: ApplicationInfo = {
  guiVersion: currentGuiVersion,
  dependencies: [],
  systemDependencies: [],
  plugins: [],
};

const NPM_GLOBAL_PATH_SETTING = 'npmGlobalPath';
const SYSTEM_UPDATE_CHECK_SETTING = 'guiSystemUpdateCheck';
const TELEMETRY_SETTING = 'telemetry';
const FULL_LOG_ON_SYSTEM_SETTING = 'fullLogOnSystem';

type ClientSettings = ReturnType<GlobalContext['getSettings']> & {
  npmGlobalPath?: string;
  guiSystemUpdateCheck?: boolean;
};

function getClientSettings(): ClientSettings {
  return GlobalContext.getInstance().getSettings() as ClientSettings;
}

function validateNpmGlobalPath(value: string): string {
  const npmGlobalPath = value.trim();
  if (!npmGlobalPath) return '';
  if (!isAbsolute(npmGlobalPath)) {
    throw new Error('The npm global modules path must be an absolute path.');
  }
  try {
    if (!statSync(npmGlobalPath).isDirectory()) throw new Error();
  } catch {
    throw new Error(`The npm global modules path does not exist or is not a directory: "${npmGlobalPath}".`);
  }
  return npmGlobalPath;
}

function applyNpmGlobalPathOverride(): void {
  const configuredPath = getClientSettings().npmGlobalPath?.trim();
  if (!configuredPath) return;

  try {
    process.env[Commons.GLOBAL_NODE_MODULES_ENV] = validateNpmGlobalPath(configuredPath);
    CommonsLogger.log(`Using configured npm global modules path ${configuredPath}`, true);
  } catch (err: unknown) {
    CommonsLogger.error(err instanceof Error ? err.message : String(err), true);
    CommonsLogger.log('Falling back to automatic npm global modules path detection.', true);
  }
}

function getSettings(): SettingsData {
  const settings = getClientSettings();
  const systemUpdateCheck = (settings as Record<string, unknown>)[SYSTEM_UPDATE_CHECK_SETTING];
  const telemetry = (settings as Record<string, unknown>)[TELEMETRY_SETTING];
  const fullLogOnSystem = (settings as Record<string, unknown>)[FULL_LOG_ON_SYSTEM_SETTING];
  return {
    ...settings,
    guiSystemUpdateCheck: systemUpdateCheck !== false && systemUpdateCheck !== 'false',
    // opt-in: disabled unless explicitly enabled
    telemetry: telemetry === true || telemetry === 'true',
    // on unless explicitly disabled
    fullLogOnSystem: fullLogOnSystem !== false && fullLogOnSystem !== 'false',
    npmGlobalPath: settings.npmGlobalPath?.trim() || GlobalContext.getInstance().getGlobalNodeModules() || '',
  };
}

function loadApplicationInfo(): ApplicationInfo {
  const globalNodeModulesPath = GlobalContext.getInstance().getGlobalNodeModules();
  const dependencies: ApplicationInfo['dependencies'] = [{
    name: 'trm-client',
    installedVersion: getClientVersion(),
  }];
  const seen = new Set<string>();
  const queue = Object.entries(getClientNodeDependencies())
    .filter(([name]) => name.startsWith('trm-') || name === 'node-r3trans');

  while (queue.length > 0) {
    const [name, requiredVersion] = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);

    const installedPackage = Core.getNodePackage(globalNodeModulesPath, name);
    dependencies.push({
      name,
      requiredVersion,
      installedVersion: installedPackage?.version,
    });

    for (const [dependencyName, dependencyRange] of Object.entries(installedPackage?.dependencies ?? {})) {
      if ((dependencyName.startsWith('trm-') || dependencyName === 'node-r3trans') && !seen.has(dependencyName)) {
        queue.push([dependencyName, String(dependencyRange)]);
      }
    }
  }

  const nodeRfcPackage = getNodeRfcPackage();
  dependencies.push({
    name: 'node-rfc',
    installedVersion: nodeRfcPackage?.version,
  });

  const plugins = GlobalContext.getInstance().getPlugins().map(plugin => {
    try {
      const manifest = JSON.parse(readFileSync(join(plugin.location, 'package.json'), 'utf8')) as { version?: string };
      return { name: plugin.name, version: manifest.version };
    } catch {
      return { name: plugin.name };
    }
  });

  return {
    guiVersion: currentGuiVersion,
    dependencies: dependencies.sort((a, b) => a.name.localeCompare(b.name)),
    systemDependencies: [],
    plugins: plugins.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function updateSystemApplicationInfo(systemPackages: Core.TrmPackage[]): void {
  const globalNodeModulesPath = GlobalContext.getInstance().getGlobalNodeModules();
  const requiredDependencies = Core.getCoreTrmDependencies(globalNodeModulesPath) ?? {};

  const systemDependencies: ApplicationInfo['systemDependencies'] = Object.entries(requiredDependencies).map(([name, requiredVersion]) => {
    const installedPackage = systemPackages.find(candidate => candidate.compareName(name));
    let installedVersion: string | undefined;
    try {
      installedVersion = installedPackage?.manifest?.get().version;
    } catch {
      installedVersion = undefined;
    }

    return {
      name,
      requiredVersion,
      installedVersion,
    };
  });

  const trmRest = systemPackages.find(candidate => candidate.compareName('trm-rest'));
  if (trmRest) {
    let installedVersion: string | undefined;
    try {
      installedVersion = trmRest.manifest?.get().version;
    } catch {
      installedVersion = undefined;
    }
    systemDependencies.push({
      name: 'trm-rest',
      installedVersion,
    });
  }

  applicationInfo = {
    ...applicationInfo,
    systemName: Core.SystemConnector.getDest(),
    systemDependencies: systemDependencies.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function getGuiPackageName(): string | undefined {
  const packageName = process.env.TRM_GUI_REGISTRY_PACKAGE_NAME?.trim();
  return packageName || undefined;
}

const SOFTWARE_UPDATE_LOOKUP_TIMEOUT_MS = 3_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error(`Software update lookup timed out after ${timeoutMs} ms`)),
          timeoutMs
        );
        timeout.unref?.();
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function checkForSoftwareUpdate(): Promise<void> {
  const packageName = getGuiPackageName();
  if (!packageName) return;

  try {
    CommonsLogger.loading(`Checking for "${packageName}" updates...`, true);
    const channelPackage = await withTimeout(
      Core.RegistryProvider.getRegistry('public').getPackage(packageName, 'latest'),
      SOFTWARE_UPDATE_LOOKUP_TIMEOUT_MS
    );
    // The registry supplies a short-lived direct installer URL. It is deliberately
    // refreshed immediately before a download rather than cached indefinitely.
    const release = channelPackage as typeof channelPackage & {
      download_link?: string;
      checksum?: string;
    };
    const latestVersion = channelPackage.dist_tags.latest;
    const updateAvailable = Boolean(
      validSemver(currentGuiVersion)
      && validSemver(latestVersion)
      && isSemverGreater(latestVersion, currentGuiVersion)
    );
    softwareUpdate = {
      currentVersion: currentGuiVersion,
      latestVersion,
      changelog: typeof channelPackage.changelog === 'string' && channelPackage.changelog.trim()
        ? channelPackage.changelog
        : undefined,
      downloadLink: release.download_link,
      checksum: release.checksum,
      isLatest: latestVersion === currentGuiVersion,
      updateAvailable,
    };
    CommonsLogger.info(`Current version: ${softwareUpdate.currentVersion}, latest version: ${softwareUpdate.latestVersion}`, true);
  } catch (err: unknown) {
    CommonsLogger.error(`Couldn't fetch latest release of ${packageName}`, true);
    CommonsLogger.error(err instanceof Error ? err.message : String(err), true);
  }
}

async function authenticateRegistry(
  authData: Record<string, unknown>,
  authType: string
): Promise<ConnectRegistryResponse> {
  try {
    await Core.RegistryProvider.registry[selectedRegistry!.index].authenticate(authData);
    const whoami = await Core.RegistryProvider.registry[selectedRegistry!.index].whoAmI();
    if (Array.isArray(whoami.messages)) {
      if (Array.isArray(selectedRegistry!.messages)) {
        selectedRegistry!.messages = selectedRegistry!.messages.concat(whoami.messages);
      } else {
        selectedRegistry!.messages = whoami.messages;
      }
    }
    if (selectedRegistry!.aliasName) {
      RegistryAlias.update(selectedRegistry!.aliasName, Core.RegistryProvider.registry[selectedRegistry!.index].getAuthData());
    }
    Commons.Logger.success(`Connected to registry "${Core.RegistryProvider.registry[selectedRegistry!.index].name}".`);
    return {
      success: true,
      name: Core.RegistryProvider.registry[selectedRegistry!.index].name,
      user: whoami.user,
      authType,
      messages: selectedRegistry?.messages ?? [],
    };
  } catch (err: unknown) {
    Commons.Logger.error(err instanceof Error ? err.message : String(err), true);
    Commons.Logger.warning(`Registry "${Core.RegistryProvider.registry[selectedRegistry!.index].name}" login failed.`);
    return {
      success: true,
      name: Core.RegistryProvider.registry[selectedRegistry!.index].name,
      authType,
      messages: selectedRegistry?.messages ?? [],
    };
  }
}

// Owns TRM SAP/RFC execution outside Electron. Keep Core.SystemConnector work here;
// Electron main should only broker requests. See docs/rfc-worker-boundary.md.
function send(message: WorkerToHostMessage): void {
  if (process.send) process.send(message);
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.stack || err.message;
  return String(err);
}

/** Message options of trm-commons loggers (`LogMessageOptions`), forwarded to the GUI logger. */
type LogMessageOptions = { important?: boolean };

/** Trees and tables a command logs while its output is captured as data (see {@link WorkerLogger.capture}). */
interface CapturedLogOutput {
  trees: unknown[];
  tables: Array<{ header: string[]; data: string[][] }>;
}

class WorkerLogger implements ILogger {
  debug = false;
  private prefix = '';
  private commandError: string | undefined;
  private progressCounter = 0;
  private captured: CapturedLogOutput | undefined;

  private call(method: string, args: unknown[] = []): void {
    send({ type: 'logger', method, args });
  }

  resetCommandError(): void {
    this.commandError = undefined;
  }

  getCommandError(): string | undefined {
    return this.commandError;
  }

  /**
   * Runs `run` collecting the trees and tables it logs, to return them as data. They are still written to the
   * action log, as debug entries so they don't surface as user-facing messages.
   */
  async capture(run: () => Promise<void>): Promise<CapturedLogOutput> {
    const output: CapturedLogOutput = { trees: [], tables: [] };
    const previous = this.captured;
    this.captured = output;
    try {
      await run();
    } finally {
      this.captured = previous;
    }
    return output;
  }

  setPrefix(text: string): void { this.prefix = text; this.call('setPrefix', [text]); }
  removePrefix(): void { this.prefix = ''; this.call('removePrefix'); }
  getPrefix(): string { return this.prefix; }
  loading(text: string, debug?: boolean): void { this.call('loading', [text, debug]); }
  transportProgress(progress: unknown, debug?: boolean): void { this.call('transportProgress', [progress, debug]); }
  forceStop(): void { this.call('forceStop'); }
  success(text: string, debug?: boolean, options?: LogMessageOptions): void { this.call('success', [text, debug, options]); }
  error(text: string, debug?: boolean, options?: LogMessageOptions): void {
    if (!debug) this.commandError = String(text);
    this.call('error', [text, debug, options]);
  }
  warning(text: string, debug?: boolean, options?: LogMessageOptions): void { this.call('warning', [text, debug, options]); }
  info(text: string, debug?: boolean, options?: LogMessageOptions): void { this.call('info', [text, debug, options]); }
  log(text: string, debug?: boolean, options?: LogMessageOptions): void { this.call('log', [text, debug, options]); }
  table(header: string[], data: string[][], debug?: boolean): void {
    if (this.captured) {
      this.captured.tables.push({ header, data });
      debug = true;
    }
    this.call('table', [header, data, debug]);
  }
  registryResponse(response: unknown, debug?: boolean): void { this.call('registryResponse', [response, debug]); }
  tree(treeData: unknown, debug?: boolean): void {
    if (this.captured) {
      this.captured.trees.push(treeData);
      debug = true;
    }
    this.call('tree', [treeData, debug]);
  }
  msgty(msgty: string, text: string, debug?: boolean, options?: LogMessageOptions): void { this.call('msgty', [msgty, text, debug, options]); }
  progressbar(format: string, glue: string): ILoggerProgressbar {
    const id = `progress-${++this.progressCounter}`;
    this.call('progressbar', [id, format, glue]);
    return {
      start: (total: number, startValue: number, payload?: unknown) => this.call('progressbarStart', [id, total, startValue, payload]),
      update: (current: number, payload?: unknown) => this.call('progressbarUpdate', [id, current, payload]),
      stop: () => this.call('progressbarStop', [id]),
    };
  }
  multibar(format: string, glue: string): ILoggerMultibar {
    const id = `multibar-${++this.progressCounter}`;
    let barCounter = 0;
    this.call('multibar', [id, format, glue]);
    return {
      create: (total: number, startValue: number, payload?: unknown) => {
        const barId = `${id}-bar-${++barCounter}`;
        this.call('multibarCreate', [id, barId, total, startValue, payload]);
        return {
          start: (nextTotal: number, nextStartValue: number, nextPayload?: unknown) => this.call('multibarStart', [id, barId, nextTotal, nextStartValue, nextPayload]),
          update: (current: number, nextPayload?: unknown) => this.call('multibarUpdate', [id, barId, current, nextPayload]),
          stop: () => this.call('multibarBarStop', [id, barId]),
        };
      },
      stop: () => this.call('multibarStop', [id]),
    };
  }
}

class WorkerInquirer {
  private prefix = '';
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
  private valueHelps = new Map<string, ValueHelp>();
  private valueHelpCounter = 0;

  isUi(): boolean {
    return true;
  }

  async prompt(arg1: unknown): Promise<unknown> {
    const questions = Array.isArray(arg1) ? arg1 : [arg1];
    const answers: Record<string, unknown> = {};

    for (const question of questions) {
      const q = question as any;
      const shouldPrompt = await this.shouldPrompt(q, answers);
      if (!shouldPrompt) continue;

      const answer = await this.promptUntilValid(q, answers);
      const filteredAnswer = typeof q.filter === 'function'
        ? await this.runQuestionFunction(q.filter, [answer, answers])
        : answer;

      if (q.name) {
        answers[q.name] = filteredAnswer;
      }
    }

    return answers;
  }

  private async shouldPrompt(question: any, answers: Record<string, unknown>): Promise<boolean> {
    if (question?.when === undefined) return true;
    if (typeof question.when === 'boolean') return question.when;
    if (typeof question.when === 'function') return Boolean(await this.runQuestionFunction(question.when, [answers]));
    return Boolean(question.when);
  }

  private async promptUntilValid(question: any, answers: Record<string, unknown>): Promise<unknown> {
    let validationMessage: string | undefined;

    for (; ;) {
      const valueHelpIds: string[] = [];
      const promptQuestion = await this.resolveDynamicQuestionValues(question, answers, validationMessage);
      this.describeUi(promptQuestion, valueHelpIds);
      let answer: unknown;
      try {
        answer = await this.promptOne(promptQuestion);
      } finally {
        valueHelpIds.forEach(id => this.valueHelps.delete(id));
      }

      if (question.ui) {
        answer = Commons.normalizeUiValue(question.ui, answer);
        const uiValidationResult = await Commons.validateUiValue(question.ui, answer);
        if (uiValidationResult !== true) {
          validationMessage = uiValidationResult;
          continue;
        }
      }

      const validationResult = await this.validateAnswer(question, answer, answers);

      if (validationResult === true) {
        return answer;
      }

      validationMessage = typeof validationResult === 'string' ? validationResult : 'Invalid value';
    }
  }

  private describeUi(question: any, valueHelpIds: string[]): void {
    const register = (valueHelp: ValueHelp): string => {
      const id = `wvh-${++this.valueHelpCounter}`;
      this.valueHelps.set(id, valueHelp);
      valueHelpIds.push(id);
      return id;
    };
    if (question.ui) {
      question.ui = Commons.toUiDescriptor(question.ui, register);
    }
    if (question.valueHelp) {
      question.valueHelp = { id: register(question.valueHelp), key: question.valueHelp.key, columns: question.valueHelp.columns };
    }
  }

  async handleValueHelp(message: WorkerValueHelpRequest): Promise<void> {
    const valueHelp = this.valueHelps.get(message.valueHelpId);
    try {
      if (!valueHelp) throw new Error('Value help is no longer available');
      const result = await valueHelp.handler(message.ctx);
      send({ type: 'value-help-response', id: message.id, success: true, result });
    } catch (err: unknown) {
      send({ type: 'value-help-response', id: message.id, success: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  private async validateAnswer(question: any, answer: unknown, answers: Record<string, unknown>): Promise<boolean | string> {
    if (question.required && (answer === undefined || answer === null || answer === '' || (Array.isArray(answer) && answer.length === 0))) {
      return 'This field is required';
    }

    if (typeof question.validate !== 'function') {
      return true;
    }

    try {
      return await this.runQuestionFunction(question.validate, [answer, answers]) as boolean | string;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Validation error';
    }
  }

  private async resolveDynamicQuestionValues(question: any, answers: Record<string, unknown>, validationMessage?: string): Promise<any> {
    const resolved = { ...question };

    if (typeof resolved.message === 'function') {
      resolved.message = await this.runQuestionFunction(resolved.message, [answers]);
    }

    if (typeof resolved.default === 'function') {
      resolved.default = await this.runQuestionFunction(resolved.default, [answers]);
    }

    if (typeof resolved.choices === 'function') {
      resolved.choices = await this.runQuestionFunction(resolved.choices, [answers]);
    }

    if (typeof resolved.source === 'function' && resolved.choices === undefined) {
      resolved.choices = await resolved.source(undefined);
      if (resolved.type === 'search') {
        resolved.type = 'list';
      }
    }

    if (validationMessage) {
      resolved.message = `${resolved.message || ''}\n${validationMessage}`;
    }

    delete resolved.when;
    delete resolved.filter;
    delete resolved.validate;
    delete resolved.transformer;
    delete resolved.source;

    return resolved;
  }

  private async runQuestionFunction(fn: (...args: any[]) => unknown, args: unknown[]): Promise<unknown> {
    let asyncRequested = false;
    let settled = false;
    let resolveAsync: (value: unknown) => void = () => undefined;
    let rejectAsync: (err: unknown) => void = () => undefined;

    const asyncResult = new Promise<unknown>((resolve, reject) => {
      resolveAsync = resolve;
      rejectAsync = reject;
    });

    const context = {
      async: () => {
        asyncRequested = true;
        return (...callbackArgs: unknown[]) => {
          if (settled) return;
          settled = true;
          if (callbackArgs.length > 1) {
            const [errOrValue, value] = callbackArgs;
            if (errOrValue) rejectAsync(errOrValue);
            else resolveAsync(value);
            return;
          }
          resolveAsync(callbackArgs[0]);
        };
      },
    };

    const result = fn.apply(context, args);
    if (asyncRequested) return asyncResult;
    return await result;
  }

  private async promptOne(question: any): Promise<unknown> {
    const id = ++requestId;
    send({ type: 'inquirer-request', id, question });
    const result = await new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });

    if (!question?.name || typeof result !== 'object' || result === null) {
      return result;
    }

    return (result as Record<string, unknown>)[question.name];
  }

  resolve(response: WorkerInquirerResponse): void {
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    if (response.success) {
      pending.resolve(response.result);
    } else {
      pending.reject(new Error(response.error || 'Prompt failed'));
    }
  }

  setPrefix(text: string): void {
    this.prefix = text;
    send({ type: 'inquirer-prefix', action: 'set', prefix: text });
  }

  removePrefix(): void {
    this.prefix = '';
    send({ type: 'inquirer-prefix', action: 'remove', prefix: '' });
  }

  getPrefix(): string {
    return this.prefix;
  }
}

const workerInquirer = new WorkerInquirer();
const workerLogger = new WorkerLogger();

function getAllCommandMetadata(): CommandMetadata[] {
  return commands.flatMap(commandClass => {
    const metadata = commandClass.metadata;
    return (Array.isArray(metadata) ? metadata : [metadata]) as CommandMetadata[];
  });
}

function installGuiCommandAdapters(): void {
  const commandPrototype = AbstractCommand.prototype as unknown as {
    getLogger: () => ILogger;
    getInquirer: () => WorkerInquirer;
  };
  commandPrototype.getLogger = () => workerLogger;
  commandPrototype.getInquirer = () => workerInquirer;
}

let registryUserAgentInstalled = false;

// Registries send "trm-gui vX, trm-client vY, trm-core vZ" as User-Agent.
// trm-core builds the header in the RegistryV2 constructor, so the external
// agent is injected there; requires GlobalContext to be loaded (client version).
function installRegistryUserAgent(): void {
  if (registryUserAgentInstalled) return;
  registryUserAgentInstalled = true;

  const externalUserAgent = `trm-gui v${currentGuiVersion}, trm-client v${getClientVersion()}`;
  const registryPrototype = Core.RegistryV2.prototype as unknown as {
    _externalUserAgent?: string;
    getDefaultAxiosHeaders: () => { get: (header: string) => unknown };
  };
  const originalGetDefaultAxiosHeaders = registryPrototype.getDefaultAxiosHeaders;
  registryPrototype.getDefaultAxiosHeaders = function (this: typeof registryPrototype) {
    this._externalUserAgent = externalUserAgent;
    return originalGetDefaultAxiosHeaders.call(this);
  };

  // trm-client prepends its own agent to the header after construction: restore the triplet.
  const aliasPrototype = RegistryAlias.prototype;
  const originalGetRegistry = aliasPrototype.getRegistry;
  aliasPrototype.getRegistry = function (this: RegistryAlias) {
    const registry = originalGetRegistry.call(this);
    if (registry instanceof Core.RegistryV2) {
      const registryV2 = registry as unknown as typeof registryPrototype & {
        _axiosInstance?: { defaults: { headers: Record<string, unknown> } };
      };
      if (registryV2._axiosInstance) {
        registryV2._axiosInstance.defaults.headers['User-Agent'] = registryV2.getDefaultAxiosHeaders().get('User-Agent');
      }
    }
    return registry;
  };
}

/**
 * GlobalContext.load() looks up the latest trm-client on npmjs.org when its cache is expired: without a
 * timeout, and failing the whole load when npm is unreachable. Only the CLI uses that version, so the
 * lookup is skipped by reporting the cache as valid while loading.
 */
async function loadGlobalContext(): Promise<void> {
  const context = GlobalContext.getInstance() as unknown as {
    load: () => Promise<void>;
    isStringCacheEntryValid?: () => boolean;
  };
  context.isStringCacheEntryValid = () => true;
  try {
    await context.load();
  } finally {
    // drops the override: the prototype method is back
    delete context.isStringCacheEntryValid;
  }
}

/** trm-core caches a failed ping for a minute: forget it, so that connecting again really tries again. */
function forgetFailedPing(registry: Core.AbstractRegistry): void {
  (registry as unknown as { _cache?: { del: (key: string) => void } })._cache?.del('ping');
}

async function initialize(): Promise<void> {
  if (initialized) return;
  if (initializePromise) return initializePromise;

  initializePromise = (async () => {
    configurePluginPeerResolution();
    installGuiCommandAdapters();
    CommonsLogger.logger = workerLogger;
    CommonsInquirer.inquirer = workerInquirer as any;

    applyNpmGlobalPathOverride();
    installRegistryConnectTimeout();
    await loadGlobalContext();
    await Commons.Plugin.call<{ core: typeof Core }>('client', 'loadCore', { core: Core });
    await Commons.Plugin.call<{ commons: typeof Commons }>('client', 'loadCommons', { commons: Commons });
    installRegistryUserAgent();
    RegistryAlias.getAll().forEach(o => {
      const aliasRegistry = RegistryAlias.get(o.alias).getRegistry();
      Core.RegistryProvider.registry.push(aliasRegistry);
    });
    await checkForSoftwareUpdate();
    try {
      applicationInfo = loadApplicationInfo();
    } catch (err: unknown) {
      CommonsLogger.error(`Couldn't load application info`, true);
      CommonsLogger.error(err instanceof Error ? err.message : String(err), true);
    }
    initialized = true;
  })();

  try {
    await initializePromise;
  } finally {
    if (!initialized) initializePromise = undefined;
  }
}

function updateDashboardRegistryTotals(): void {
  if (!dashboardData?.packages) return;
  dashboardData.updatesAvailable = dashboardData.packages.filter(p =>
    p.foundInRegistry === true
    && p.latestAllowedVersion !== undefined
    && validSemver(p.version)
    && validSemver(p.latestAllowedVersion)
    && isSemverGreater(p.latestAllowedVersion, p.version)
  ).length;
}

/** Installed packages that depend on `sourcePackage`, with the range each one requires. */
function getInstalledDependants(sourcePackage: Core.TrmPackage): Array<{ name: string; range: string }> {
  return (packages ?? []).flatMap(candidate => {
    if (!candidate.manifest || Core.TrmPackage.compare(candidate, sourcePackage)) return [];
    return (candidate.manifest.get().dependencies ?? [])
      .filter(dependency => Core.TrmPackage.compare(
        new Core.TrmPackage(dependency.name, Core.RegistryProvider.getRegistry(dependency.registry)),
        sourcePackage
      ))
      .map(dependency => ({ name: candidate.packageName, range: dependency.version }));
  });
}

/** Installed dependants whose required range the installed release of `sourcePackage` doesn't satisfy. */
function getConflictingDependants(version: string, sourcePackage: Core.TrmPackage): Array<{ name: string; range: string }> {
  if (!validSemver(version)) return [];
  return getInstalledDependants(sourcePackage).filter(dependant =>
    !validRange(dependant.range) || !satisfies(version, dependant.range, { includePrerelease: true })
  );
}

async function applyDashboardDependantRanges(row: DashboardPackageData, sourcePackage: Core.TrmPackage): Promise<void> {
  if (!row.latestInRegistry || !validSemver(row.version) || !validSemver(row.latestInRegistry)) return;

  const dependants = getInstalledDependants(sourcePackage);

  row.latestAllowedVersion = row.latestInRegistry;
  row.updateBlocked = false;
  row.blockingDependants = [];
  // Already on (or past) the latest release: there is no update for dependants to block.
  if (!isSemverGreater(row.latestInRegistry, row.version)) return;
  if (dependants.length === 0) return;

  const acceptsLatest = dependants.every(dependant =>
    validRange(dependant.range) && satisfies(row.latestInRegistry!, dependant.range, { includePrerelease: true })
  );
  if (acceptsLatest) return;

  const packageData = await sourcePackage.registry.getPackage(row.name, row.latestInRegistry);
  const yankedVersions = new Set(packageData.yanked_versions ?? []);
  const allowedVersions = (packageData.versions ?? [])
    .filter(version => validSemver(version) && !yankedVersions.has(version))
    .filter(version => dependants.every(dependant =>
      Boolean(validRange(dependant.range))
      && satisfies(version, dependant.range, { includePrerelease: true })
    ))
    .sort(rcompare);
  row.latestAllowedVersion = allowedVersions[0];
  row.updateBlocked = !row.latestAllowedVersion || !isSemverGreater(row.latestAllowedVersion, row.version);
  row.blockingDependants = dependants.filter(dependant =>
    !validRange(dependant.range)
    || !satisfies(row.latestInRegistry!, dependant.range, { includePrerelease: true })
  );
}

function getDashboardRegistryPackageNames(): string[] {
  const checkSystemUpdates = getSettings().guiSystemUpdateCheck !== false;
  return dashboardData?.packages
    ?.filter(p => checkSystemUpdates || !isTrmSystemPackage(p.name))
    ?.map(p => p.name) || [];
}

async function enrichDashboardRegistryData(packageNames: string[]): Promise<void> {
  if (!dashboardData?.packages?.length || !packages?.length) return;

  // The same package name can be installed from more than one registry (e.g. local and public): check every row.
  const requestedNames = new Set(packageNames.map(name => name.trim()).filter(Boolean));
  const rowsToCheck = dashboardData.packages
    .filter(row => requestedNames.has(row.name) && !row.registryStatusChecked);

  if (rowsToCheck.length === 0) return;

  const registryGroups: Array<{
    registry: Core.AbstractRegistry;
    packages: Array<{ row: DashboardPackageData; sourcePackage: Core.TrmPackage; version: string }>;
  }> = [];

  for (const row of rowsToCheck) {
    const sourcePackage = findDashboardSourcePackage(row);
    // Local packages have no registry to compare with.
    if (!sourcePackage || isLocalPackage(sourcePackage)) {
      row.registryStatusChecked = true;
      row.foundInRegistry = false;
      continue;
    }

    const group = registryGroups.find(candidate => candidate.registry.compare(sourcePackage.registry));
    const packageToCompare = {
      row,
      sourcePackage,
      version: sourcePackage.manifest?.get()?.version || '',
    };

    if (group) {
      group.packages.push(packageToCompare);
    } else {
      registryGroups.push({ registry: sourcePackage.registry, packages: [packageToCompare] });
    }
  }

  const rowsToCompare = registryGroups.reduce((count, group) => count + group.packages.length, 0);
  if (rowsToCompare > 0) {
    CommonsLogger.logger.loading(`Checking registry data for ${rowsToCompare} dashboard package${rowsToCompare === 1 ? '' : 's'}...`, true);
  }

  await Promise.all(registryGroups.map(async ({ registry, packages: packagesToCompare }) => {
    try {
      CommonsLogger.logger.loading(`Comparing ${packagesToCompare.length} package${packagesToCompare.length === 1 ? '' : 's'} with registry "${registry.name}"...`, true);
      const comparisons = await registry.batchCompare(packagesToCompare.map(({ sourcePackage, version }) => ({
        name: sourcePackage.packageName,
        version,
      })));
      const comparisonByName = new Map(comparisons.map(comparison => [comparison.name, comparison]));

      for (const { row, sourcePackage } of packagesToCompare) {
        const comparison = comparisonByName.get(sourcePackage.packageName);
        row.foundInRegistry = Boolean(comparison && !comparison.error && comparison.latestVersion);
        row.latestInRegistry = comparison?.latestVersion;
        row.latestInstalled = comparison?.comparison === '=';
        row.registryStatusChecked = true;

        if (row.foundInRegistry) {
          try {
            await applyDashboardDependantRanges(row, sourcePackage);
          } catch (err: unknown) {
            row.latestAllowedVersion = row.version;
            row.updateBlocked = true;
            CommonsLogger.logger.error(
              `Couldn't resolve a dependant-compatible release for "${sourcePackage.packageName}": ${err instanceof Error ? err.message : String(err)}`,
              true
            );
          }
          CommonsLogger.logger.info(`Package "${sourcePackage.packageName}" latest release is ${row.latestInRegistry}`, true);
        } else {
          CommonsLogger.logger.error(`Package "${sourcePackage.packageName}" latest release was not found${comparison?.error ? `: ${comparison.error}` : ''}`, true);
        }
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      for (const { row, sourcePackage } of packagesToCompare) {
        row.foundInRegistry = false;
        row.latestInRegistry = undefined;
        row.latestAllowedVersion = undefined;
        row.latestInstalled = undefined;
        row.updateBlocked = undefined;
        row.blockingDependants = undefined;
        row.registryStatusChecked = true;
        CommonsLogger.logger.error(`Registry comparison failed for package "${sourcePackage.packageName}": ${error}`, true);
      }
    }
  }));

  updateDashboardRegistryTotals();
}

function isLocalPackage(p: Core.TrmPackage): boolean {
  return p.registry?.getRegistryType() === Core.RegistryType.LOCAL;
}

/** The installed package a dashboard row was built from: name and registry identify it. */
function findDashboardSourcePackage(row: Pick<DashboardPackageData, 'name' | 'registryName'>): Core.TrmPackage | undefined {
  return packages?.find(p => p.packageName === row.name && (p.registry?.name || 'Unknown') === row.registryName);
}

const TRM_SYSTEM_PACKAGE_NAMES = [Core.TRM_SERVER_PACKAGE_NAME, Core.TRM_REST_PACKAGE_NAME];

function isTrmSystemPackage(packageName: unknown): boolean {
  return typeof packageName === 'string' && TRM_SYSTEM_PACKAGE_NAMES.includes(packageName.trim());
}

function getSystemUpdateType(currentVersion: string, latestVersion: string, required: boolean): SystemPackageUpdateType {
  if (required) return 'required';
  switch (semverDiff(currentVersion, latestVersion)) {
    case 'major':
    case 'premajor':
      return 'major';
    case 'minor':
    case 'preminor':
      return 'minor';
    default:
      return 'patch';
  }
}

async function loadSystemUpdates(): Promise<void> {
  if (!dashboardData?.packages || dashboardData.systemUpdates) return;

  if (getSettings().guiSystemUpdateCheck === false) {
    dashboardData.systemUpdates = [];
    return;
  }

  const outdatedRows = dashboardData.packages.filter(row =>
    isTrmSystemPackage(row.name)
    && row.latestAllowedVersion
    && validSemver(row.version)
    && validSemver(row.latestAllowedVersion)
    && isSemverGreater(row.latestAllowedVersion, row.version)
  );
  const globalNodeModulesPath = GlobalContext.getInstance().getGlobalNodeModules();
  const clientCoreRange = getClientNodeDependencies()['trm-core'];
  const installedCoreVersion = Core.getNodePackage(globalNodeModulesPath, 'trm-core')?.version;
  const coreServerRange = Core.getCoreTrmDependencies(globalNodeModulesPath)?.[Core.TRM_SERVER_PACKAGE_NAME];
  const clientAllowsInstalledCore = Boolean(
    validRange(clientCoreRange)
    && validSemver(installedCoreVersion)
    && satisfies(installedCoreVersion, clientCoreRange, { includePrerelease: true })
  );

  // trm-core only works with a trm-server release in its declared range: an installed
  // trm-server below that range makes the update mandatory (trm-rest included, as
  // updating trm-rest brings trm-server along).
  const installedServerVersion = dashboardData.packages.find(row => row.name === Core.TRM_SERVER_PACKAGE_NAME)?.version;
  const serverRequirementUnmet = Boolean(
    validRange(coreServerRange)
    && validSemver(installedServerVersion)
    && isSemverBelowRange(installedServerVersion!, coreServerRange!)
  );

  const updates = await Promise.all(outdatedRows.map(async row => {
    const sourcePackage = findDashboardSourcePackage(row);
    const updateVersion = row.latestAllowedVersion!;
    let changelog: string | undefined;
    let releaseManifest: { dependencies?: Array<{ name?: unknown; version?: unknown }> } | undefined;
    try {
      const view = await sourcePackage?.registry.getPackage(row.name, updateVersion);
      changelog = typeof view?.changelog === 'string' && view.changelog.trim() ? view.changelog : undefined;
      releaseManifest = view?.manifest;
    } catch (err: unknown) {
      CommonsLogger.logger.error(`Couldn't fetch "${row.name}" v${row.latestInRegistry} changelog: ${err instanceof Error ? err.message : String(err)}`, true);
    }

    if (row.name === Core.TRM_SERVER_PACKAGE_NAME) {
      const allowed = clientAllowsInstalledCore
        && Boolean(validRange(coreServerRange))
        && satisfies(updateVersion, coreServerRange, { includePrerelease: true });
      if (!allowed) {
        CommonsLogger.logger.info(
          `Skipping "${row.name}" v${updateVersion}: it is outside the trm-server range supported by the trm-core version allowed by the installed trm-client.`,
          true
        );
        return undefined;
      }
    }

    if (row.name === Core.TRM_REST_PACKAGE_NAME) {
      const serverDependency = releaseManifest?.dependencies?.find(dependency => dependency.name === Core.TRM_SERVER_PACKAGE_NAME);
      const restServerRange = typeof serverDependency?.version === 'string' ? serverDependency.version : undefined;
      const allowed = Boolean(
        validRange(restServerRange)
        && validRange(coreServerRange)
        && subset(restServerRange!, coreServerRange)
      );
      if (!allowed) {
        CommonsLogger.logger.info(
          `Skipping "${row.name}" v${updateVersion}: its trm-server dependency is not allowed by the installed trm-core range.`,
          true
        );
        return undefined;
      }
    }

    CommonsLogger.logger.info(`Package "${row.name}" can be updated from ${row.version} to ${updateVersion}`, true);
    return {
      name: row.name,
      currentVersion: row.version,
      latestVersion: updateVersion,
      changelog,
      updateType: getSystemUpdateType(row.version, updateVersion, serverRequirementUnmet),
      requiredServerRange: serverRequirementUnmet ? coreServerRange : undefined,
    };
  }));
  dashboardData.systemUpdates = updates.filter((update): update is NonNullable<typeof update> => update !== undefined);
}

async function renewSystemConnection(silent = false): Promise<void> {
  const previousSystem = Core.SystemConnector.systemConnector;
  if (!previousSystem) return;
  const system = previousSystem.getNewConnection();
  await previousSystem.closeConnection().catch(() => undefined);
  await system.connect(silent);
  Core.SystemConnector.systemConnector = system;
  await Commons.Plugin.call<Core.ISystemConnector>('client', 'onInitializeSystemConnector', Core.SystemConnector.systemConnector);
  packages = undefined;
  dashboardData = undefined;
}

async function getDashboardData(options: DashboardDataOptions): Promise<WorkerDashboardData> {
  if (!Core.SystemConnector.systemConnector) {
    return { connected: false };
  }
  const refresh = Boolean(options.refresh);
  const includeLocals = typeof options.includeLocals === 'boolean' ? options.includeLocals : dashboardIncludeLocals;
  if (includeLocals !== dashboardIncludeLocals) {
    // Rebuild the rows from the installed packages already read: those always include local ones.
    dashboardIncludeLocals = includeLocals;
    dashboardData = undefined;
  }
  if (refresh) {
    // Package operations can replace objects used by the active connector. A fresh
    // connection also ensures the package list is read from the current system state.
    await renewSystemConnection(true);
  }
  var loadedDashboardData = false;
  if (!dashboardData || refresh) {
    loadedDashboardData = true;
    var packagesData: any[] = [];
    var dirtyPackages = 0;
    if (refresh || !packages) {
      CommonsLogger.logger.loading(`Loading "${Core.SystemConnector.getDest()}" packages...`, true);
      // Always read local packages too: commands and dependant checks need the full list.
      packages = await Core.SystemConnector.getInstalledPackages(true, true);
      updateSystemApplicationInfo(packages);
    }
    const dashboardPackages = includeLocals ? packages : packages.filter(p => !isLocalPackage(p));
    for (const p of dashboardPackages) {
      const manifest = p.manifest?.get();
      const linkedTransport = p.getTransport();
      const manifestJson = p.manifest?.getJSON();
      const dirty = p.isDirty();
      if (dirty) {
        dirtyPackages++;
      }
      packagesData.push({
        name: p.packageName,
        registryName: p.registry?.name || 'Unknown',
        version: manifest?.version || 'Unknown',
        sapPackage: p.getDevclass?.() || 'Unknown',
        installTransportRequest: linkedTransport?.trkorr || '',
        manifest: manifestJson ? JSON.parse(manifestJson) : {},
        dirty,
        registryStatusChecked: false,
        conflictingDependants: getConflictingDependants(manifest?.version || '', p),
      });
    }
    dashboardData = {
      connected: true,
      name: systemInfo.alias || systemInfo.name,
      packages: packagesData,
      totalPackages: dashboardPackages.length,
      updatesAvailable: 0,
      dirtyPackages
    };
  }
  await enrichDashboardRegistryData(getDashboardRegistryPackageNames());
  await loadSystemUpdates();
  if (loadedDashboardData) {
    CommonsLogger.logger.success(refresh
      ? `${dashboardData.packages!.length} packages refreshed.`
      : `${dashboardData.packages!.length} packages loaded.`
    );
  }
  return dashboardData;
}

// System connectors don't expose the logon client publicly; RFC and REST connectors keep it in their login data.
function getSystemLogonClient(system: Core.ISystemConnector): string | undefined {
  const client = (system as unknown as { _login?: { client?: unknown } })._login?.client;
  return typeof client === 'string' && client.trim() ? client.trim() : undefined;
}

async function selectSystemConnector(payload: ConnectSystemPayload = {}): Promise<{
  system: Core.ISystemConnector;
  alias?: string;
  type: string;
}> {
  if (payload.alias) {
    const connectionAlias = SystemAlias.get(payload.alias);
    return {
      system: connectionAlias.getConnection(),
      alias: payload.alias,
      type: connectionAlias.type,
    };
  }

  const pickedConnection = await connect({}, true, false);
  const connection = pickedConnection.connect;
  if (!connection.getSystemConnector) {
    throw new Error('Selected connection does not provide a system connector!');
  }
  return {
    system: connection.getSystemConnector() as Core.ISystemConnector,
    alias: pickedConnection.alias,
    type: connection.name,
  };
}

async function compareDashboardSystem(): Promise<WorkerCompareDashboardSystemResult> {
  let comparisonSystem: Core.ISystemConnector | undefined;
  let destination = '';
  let comparisonPackages: Core.TrmPackage[] = [];

  try {
    const selectedSystem = await selectSystemConnector();
    comparisonSystem = selectedSystem.system;
    await comparisonSystem.connect(false);
    destination = comparisonSystem.getDest();
    if (!destination) {
      throw new Error('Selected connection does not provide a system destination!');
    }

    CommonsLogger.logger.loading(`Loading "${destination}" packages for comparison...`, true);
    comparisonPackages = await comparisonSystem.getInstalledPackages(true, true);
  } finally {
    if (comparisonSystem) {
      const systemToClose = comparisonSystem;
      comparisonSystem = undefined;
      try {
        await systemToClose.closeConnection();
      } catch (err: unknown) {
        CommonsLogger.logger.warning(`Failed to close comparison connection${destination ? ` "${destination}"` : ''}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const result: WorkerCompareDashboardSystemResult = {
    success: true,
    system: {
      destination,
      packages: comparisonPackages.map(comparisonPackage => {
        let version = 'Unknown';
        try {
          version = comparisonPackage.manifest?.get()?.version || 'Unknown';
        } catch {
          version = 'Unknown';
        }
        return {
          name: comparisonPackage.packageName,
          registryName: comparisonPackage.registry?.name || 'Unknown',
          version,
        };
      }),
    },
  };
  CommonsLogger.logger.success(`${comparisonPackages.length} packages loaded from "${destination}" for comparison.`);
  return result;
}

async function getPackageDirtyEntries(params: PackageDirtyEntriesPayload): Promise<WorkerPackageDirtyEntriesData> {
  const packageName = params.packageName?.trim();
  const sourcePackage = packages!.find(p => p.compareName(packageName) && p.compareRegistry(Core.RegistryProvider.registry[selectedRegistry!.index]));
  if (!sourcePackage) {
    throw new Error(`Package "${packageName}" was not found.`);
  }

  const entries = sourcePackage.getDirtyEntries().map(entry => ({
    trkorr: String(entry.trkorr || ''),
    pgmid: String(entry.pgmid || ''),
    object: String(entry.object || ''),
    objName: String(entry.objName || ''),
    as4Text: String(entry.as4Text || ''),
  }));

  return {
    success: true,
    packageName: sourcePackage.packageName,
    registryName: sourcePackage.registry?.name,
    entries
  };
}

/** Thrown from the diff progress callback to stop trm-core polling a cancelled comparison. */
class ReleaseDiffCancelledError extends Error {
  constructor() {
    super('Comparison cancelled.');
    this.name = 'ReleaseDiffCancelledError';
  }
}

/** Cancel functions of the running comparisons, by {@link releaseDiffKey}. */
const runningDiffs = new Map<string, () => void>();

/** Differences between two releases of a package (installed → latest), computed by its registry. */
async function getPackageDiff(params: PackageDiffPayload): Promise<WorkerPackageDiffData> {
  const packageName = params.packageName?.trim();
  const registry = Core.RegistryProvider.getRegistry(params.registryName);
  if (!registry) {
    throw new Error(`Package "${packageName}" registry was not found.`);
  }
  // Keyed by the requested releases: the Compare page matches progress and cancels with them.
  const progressKey = releaseDiffKey({ ...params, packageName });
  // Distribution tags (e.g. "latest") are compared as the release they point to.
  const resolveRelease = async (release: string | undefined): Promise<string | undefined> => {
    const value = release?.trim();
    if (!value || validSemver(value)) return value;
    const view = await registry.getPackage(packageName, value);
    const version = view?.manifest?.version;
    if (!version) throw new Error(`Cannot resolve release "${value}" of ${packageName}.`);
    return version;
  };
  const [from, to] = await Promise.all([resolveRelease(params.from), resolveRelease(params.to)]);
  if (!from || !to || from === to) {
    throw new Error(`Choose two different releases of "${packageName}" to compare.`);
  }
  const base = { packageName, from, to };
  CommonsLogger.logger.loading(`Comparing ${packageName} ${from} → ${to}...`);

  // trm-core takes no abort signal: a cancelled comparison resolves right away, and its polling
  // stops at the next progress update (the callback throws).
  let cancelled = false;
  let cancel: () => void = () => undefined;
  const cancellation = new Promise<WorkerPackageDiffData>(resolve => {
    cancel = () => {
      cancelled = true;
      resolve({ ...base, success: false, cancelled: true, error: 'Comparison cancelled.' });
    };
  });
  runningDiffs.get(progressKey)?.();
  runningDiffs.set(progressKey, cancel);

  // Steps go to a progress bar (drawn by the Compare page) and, once per change, to the log file.
  let progressbar: ILoggerProgressbar | undefined;
  let progressTotal: number | undefined;
  let lastProgress = '';
  const comparison = (async (): Promise<WorkerPackageDiffData> => {
    try {
      const report = await registry.diff(packageName, from, to, {
        onProgress: progress => {
          if (cancelled) throw new ReleaseDiffCancelledError();
          const message = progress.message || 'Comparing releases';
          const payload: ReleaseDiffProgressPayload = { releaseDiff: progressKey, message };
          if (!progressbar) {
            progressbar = CommonsLogger.logger.progressbar(`Comparing ${packageName} {message} [{bar}] {value}/{total}`, '>');
          }
          if (progressTotal !== progress.steps) {
            progressTotal = progress.steps;
            progressbar.start(progress.steps, progress.step, payload);
          } else {
            progressbar.update(progress.step, payload);
          }
          const text = `${message} (${progress.step}/${progress.steps})...`;
          if (text !== lastProgress) {
            lastProgress = text;
            CommonsLogger.logger.loading(text);
          }
        }
      });
      return { ...base, success: true, report: report as WorkerPackageDiffData['report'] };
    } catch (e) {
      if (e instanceof Core.RegistryDiffError) {
        const proPlanRequired = e.proPlanRequired || e.status === 401;
        return {
          ...base,
          success: false,
          error: proPlanRequired ? `Comparing releases on registry "${registry.name}" requires an active Pro plan.` : e.message,
          errorCode: e.code,
          proPlanRequired,
        };
      }
      throw e;
    }
  })();
  // A cancelled comparison may still fail later (its polling stops by throwing): nobody waits on it.
  comparison.catch(() => undefined);

  try {
    const result = await Promise.race([comparison, cancellation]);
    if (result.cancelled) {
      CommonsLogger.logger.warning(`Comparison of ${packageName} ${from} → ${to} cancelled.`);
    }
    return result;
  } finally {
    if (runningDiffs.get(progressKey) === cancel) runningDiffs.delete(progressKey);
    progressbar?.stop();
  }
}

/** Cancels the running comparison of the same package and releases, if any. */
function cancelPackageDiff(params: PackageDiffPayload): void {
  runningDiffs.get(releaseDiffKey({ ...params, packageName: params.packageName?.trim() }))?.();
}

async function changelog(params: PackageChangelogPayload): Promise<string> {
  const registry = Core.RegistryProvider.getRegistry(params.registryName);
  if (registry) {
    const view = await registry.getPackage(params.packageName, 'latest');
    if (view.changelog) {
      return view.changelog;
    } else {
      return 'No changelog available.';
    }
  } else {
    throw new Error(`Package "${params.packageName}" registry was not found.`);
  }
}

/* Registry navigation (optional registry capability) */

const REGISTRY_SEARCH_PAGE_LIMIT = 25;

function isRegistryFeatureUnsupportedError(err: unknown): err is Core.RegistryFeatureUnsupportedError {
  return err instanceof Core.RegistryFeatureUnsupportedError
    || (err instanceof Error && err.name === 'RegistryFeatureUnsupportedError');
}

function isRegistryPackageNotFoundError(err: unknown): err is Core.RegistryPackageNotFoundError {
  return err instanceof Core.RegistryPackageNotFoundError
    || (err instanceof Error && err.name === 'RegistryPackageNotFoundError');
}

/**
 * Runs a navigation read on the registry selected in the GUI (the instance authenticated by
 * connectRegistry/loginRegistry) and maps the optional-feature errors to a result status.
 */
async function registryNavigation<T>(
  description: string,
  read: (registry: Core.AbstractRegistry) => Promise<T>,
): Promise<RegistryNavigationResult<T>> {
  if (!selectedRegistry) {
    const message = 'No registry is connected.';
    Commons.Logger.error(message);
    return { status: 'error', message };
  }
  const registry = Core.RegistryProvider.registry[selectedRegistry.index];
  Commons.Logger.loading(`${description} on registry "${registry.name}"...`, true);
  try {
    const data = await read(registry);
    Commons.Logger.success(`${description} on registry "${registry.name}" completed.`, true);
    return { status: 'ok', data };
  } catch (err: unknown) {
    if (isRegistryFeatureUnsupportedError(err)) {
      Commons.Logger.warning(err.message, true);
      return { status: 'unsupported', feature: String(err.feature) };
    }
    if (isRegistryPackageNotFoundError(err)) {
      Commons.Logger.warning(err.message, true);
      return { status: 'notFound' };
    }
    const message = err instanceof Error ? err.message : String(err);
    Commons.Logger.error(message);
    return { status: 'error', message };
  }
}

function toMaintainers(maintainers: RegistryMaintainer[] | undefined): RegistryMaintainerData[] {
  return (maintainers ?? []).map(maintainer => ({
    name: String(maintainer.name),
    type: maintainer.type === 'organization' ? 'organization' : 'user',
  }));
}

function toStringList(values: string[] | undefined): string[] | undefined {
  const list = (values ?? []).map(value => String(value).trim()).filter(Boolean);
  return list.length > 0 ? list : undefined;
}

function getPackageVersion(params: RegistryPackagePayload): string | undefined {
  return params.version?.trim() || undefined;
}

function getPackageName(params: RegistryPackagePayload): string {
  const name = params.name?.trim();
  if (!name) throw new Error('Package name is required.');
  return name;
}

function toSearchData(search: RegistrySearch): RegistrySearchData {
  return {
    total: Number(search.total) || 0,
    page: Number(search.page) || 1,
    limit: Number(search.limit) || REGISTRY_SEARCH_PAGE_LIMIT,
    results: (search.results ?? []).map(item => ({
      name: item.name,
      version: item.version,
      description: item.description,
      license: item.license,
      maintainers: toMaintainers(item.maintainers),
      releaseDate: item.release_date,
      downloads: Number(item.downloads) || 0,
      private: Boolean(item.private),
    })),
  };
}

function toPackageInfoData(info: RegistryPackageInfo): RegistryPackageInfoData {
  return {
    name: info.name,
    version: info.version,
    description: info.description,
    license: info.license,
    releaseDate: info.release_date,
    private: Boolean(info.private),
    deprecated: Boolean(info.deprecated),
    deprecatedMessage: info.deprecated_message,
    website: info.website,
    git: info.git,
    keywords: info.keywords ?? [],
    maintainers: toMaintainers(info.maintainers),
    downloads: Number(info.downloads) || 0,
    versions: info.versions ?? [],
    versionDates: info.version_dates ?? {},
    yankedVersions: info.yanked_versions ?? [],
    distTags: info.dist_tags ?? {},
    dependencies: (info.dependencies ?? []).map(dependency => ({ name: dependency.name, version: dependency.version })),
    hasNamespace: Boolean(info.has_namespace),
    hasLicenseFiles: Boolean(info.has_license_text || info.has_notice_text),
  };
}

function registrySearch(params: RegistrySearchPayload): Promise<RegistryNavigationResult<RegistrySearchData>> {
  return registryNavigation('Package search', async registry => toSearchData(await registry.search({
    q: params.q?.trim() || undefined,
    keywords: toStringList(params.keywords),
    maintainers: toStringList(params.maintainers),
    organizations: toStringList(params.organizations)?.map(organization => organization.replace(/^@/, '')),
    sort: params.sort,
    page: params.page && params.page > 0 ? Math.floor(params.page) : 1,
    limit: Math.min(REGISTRY_SEARCH_PAGE_LIMIT, params.limit && params.limit > 0 ? Math.floor(params.limit) : REGISTRY_SEARCH_PAGE_LIMIT),
  })));
}

function registryPackageInfo(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryPackageInfoData>> {
  return registryNavigation(`Package "${params.name}" info`, async registry =>
    toPackageInfoData(await registry.getPackageInfo(getPackageName(params), getPackageVersion(params))));
}

function registryReadme(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryReadmeData>> {
  return registryNavigation(`Package "${params.name}" README`, async registry => {
    const readme = await registry.getReadme(getPackageName(params), getPackageVersion(params));
    return { name: readme.name, version: readme.version, readme: typeof readme.readme === 'string' ? readme.readme : null };
  });
}

function registryLicense(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryLicenseData>> {
  return registryNavigation(`Package "${params.name}" license`, async registry => {
    const license = await registry.getLicense(getPackageName(params), getPackageVersion(params));
    return { name: license.name, version: license.version, licenseText: license.license_text ?? null, noticeText: license.notice_text ?? null };
  });
}

function registryManifest(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryManifestData>> {
  return registryNavigation(`Package "${params.name}" manifest`, async registry => {
    const manifest = await registry.getManifest(getPackageName(params), getPackageVersion(params));
    // plain JSON: the manifest is shown as data in the renderer
    return JSON.parse(JSON.stringify({ name: manifest.name, version: manifest.version, manifest: manifest.manifest ?? {} })) as RegistryManifestData;
  });
}

function registryNamespace(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryNamespaceData>> {
  return registryNavigation(`Package "${params.name}" namespace`, async registry => {
    const namespace = await registry.getNamespace(getPackageName(params), getPackageVersion(params));
    return {
      namespace: namespace.namespace,
      descriptions: (namespace.descriptions ?? []).map(description => ({
        language: description.language,
        description: description.description,
        owner: description.owner,
      })),
    };
  });
}

/**
 * Runs the `content` command with `full` on the selected registry and returns the tree and table it logs.
 * The command logs its own messages and errors.
 */
async function registryContent(params: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryContentData>> {
  if (!selectedRegistry) {
    const message = 'No registry is connected.';
    Commons.Logger.error(message);
    return { status: 'error', message };
  }
  const registry = Core.RegistryProvider.registry[selectedRegistry.index];
  let output: CapturedLogOutput;
  try {
    const packageName = getPackageName(params);
    output = await workerLogger.capture(() => runCommandHandler('content', {
      package: packageName,
      version: getPackageVersion(params) ?? 'latest',
      full: true,
    }, { registry }));
  } catch (err: unknown) {
    if (isRegistryFeatureUnsupportedError(err)) return { status: 'unsupported', feature: String(err.feature) };
    if (isRegistryPackageNotFoundError(err)) return { status: 'notFound' };
    // the command already logged why it failed and only throws "Action failed."
    return { status: 'error', message: workerLogger.getCommandError() ?? (err instanceof Error ? err.message : String(err)) };
  }
  const transports = output.tables[0];
  // plain JSON: the tree is shown as data in the renderer
  return {
    status: 'ok',
    data: JSON.parse(JSON.stringify({
      tree: output.trees[0] ?? null,
      transports: transports ? { header: transports.header, data: transports.data } : undefined,
    })) as RegistryContentData,
  };
}

async function handleRequest(message: WorkerRequest): Promise<void> {
  try {
    await initialize();
    if (message.method === 'initialize') {
      send({ id: message.id, success: true });
      return;
    }

    if (message.method === 'getSoftwareUpdate') {
      send({ id: message.id, success: true, result: softwareUpdate });
      return;
    }

    if (message.method === 'getApplicationInfo') {
      send({ id: message.id, success: true, result: applicationInfo });
      return;
    }

    if (message.method === 'refreshSoftwareUpdate') {
      await checkForSoftwareUpdate();
      send({ id: message.id, success: true, result: softwareUpdate });
      return;
    }

    if (message.method === 'getCommandMetadata') {
      send({ id: message.id, success: true, result: getAllCommandMetadata() });
      return;
    }

    if (message.method === 'getRegistryAliasCount') {
      send({ id: message.id, success: true, result: Core.RegistryProvider.registry.length });
      return;
    }

    if (message.method === 'getSettings') {
      send({ id: message.id, success: true, result: getSettings() });
      return;
    }

    if (message.method === 'getSystemAliases') {
      send({
        id: message.id, success: true, result: SystemAlias.getAll().map(o => {
          return {
            alias: o.alias,
            type: o.type
          };
        })
      });
      return;
    }

    if (message.method === 'getRegistryAliases') {
      send({
        id: message.id, success: true, result: RegistryAlias.getAll().map(o => {
          return {
            alias: o.alias,
            endpointUrl: o.endpointUrl || 'public'
          };
        })
      });
      return;
    }

    if (message.method === 'setSetting') {
      const params = (message.params || {}) as { key?: string; value?: string };
      if (!params.key || params.value === undefined) {
        throw new Error('Invalid setting payload');
      }
      const value = params.key === NPM_GLOBAL_PATH_SETTING
        ? validateNpmGlobalPath(params.value)
        : params.value;
      GlobalContext.getInstance().setSetting(params.key, value);
      if (params.key === SYSTEM_UPDATE_CHECK_SETTING && dashboardData) {
        dashboardData = undefined;
      }
      send({ id: message.id, success: true, result: undefined });
      return;
    }

    if (message.method === 'connectSystem') {
      const selectedSystem = await selectSystemConnector((message.params || {}) as ConnectSystemPayload);
      const { system, alias, type } = selectedSystem;
      await system.connect(false);
      Core.SystemConnector.systemConnector = system;
      await Commons.Plugin.call<Core.ISystemConnector>('client', 'onInitializeSystemConnector', Core.SystemConnector.systemConnector);
      packages = undefined;
      dashboardData = undefined;
      systemInfo = {
        type,
        alias,
        name: system.getDest(),
        user: system.getLogonUser(),
        client: getSystemLogonClient(system),
      };
      applicationInfo = {
        ...applicationInfo,
        systemName: system.getDest(),
        systemDependencies: [],
      };
      send({ id: message.id, success: true, result: { success: true, ...systemInfo } });
      return;
    }

    if (message.method === 'connectRegistry') {
      var payload = (message && message.params ? message.params : {}) as ConnectRegistryPayload;
      var registryAlias: RegistryAlias;
      if (payload.alias) {
        registryAlias = RegistryAlias.get(payload.alias);
      } else {
        registryAlias = await pickRegistry();
      }
      // A failed connection leaves the previous selection (if any) in place, as the GUI does.
      const previousRegistry = selectedRegistry;
      selectedRegistry = { index: Core.RegistryProvider.registry.findIndex(o => o.compare(registryAlias.getRegistry())), aliasName: registryAlias.getRegistry().name };
      if (selectedRegistry.index < 0) {
        selectedRegistry = previousRegistry;
        throw new Error(`Registry was not loaded.`);
      }
      var registryPing: Awaited<ReturnType<Core.AbstractRegistry['ping']>>;
      try {
        Commons.Logger.loading(`Connecting to ${Core.RegistryProvider.registry[selectedRegistry.index].endpoint}...`);
        registryPing = await Core.RegistryProvider.registry[selectedRegistry.index].ping();
        selectedRegistry.messages = registryPing.messages;
      } catch (err: unknown) {
        Commons.Logger.error(err instanceof Error ? err.message : String(err), true);
        const unreachableRegistry = Core.RegistryProvider.registry[selectedRegistry.index];
        selectedRegistry = previousRegistry;
        forgetFailedPing(unreachableRegistry);
        throw new Error(`Registry "${unreachableRegistry.name}" is unreachable.`);
      }
      if (registryAlias.authData && registryPing.authentication_type !== 'NO_AUTH') {
        const result = await authenticateRegistry(
          registryAlias.authData,
          registryPing.authentication_type
        );
        send({ id: message.id, success: true, result });
        return;
      }
      Commons.Logger.success(`Connected to registry "${Core.RegistryProvider.registry[selectedRegistry.index].name}".`);
      send({
        id: message.id,
        success: true,
        result: {
          success: true,
          name: Core.RegistryProvider.registry[selectedRegistry.index].name,
          authType: registryPing.authentication_type,
          messages: selectedRegistry.messages ?? [],
        },
      });
      return;
    }

    if (message.method === 'loginRegistry') {
      if (!selectedRegistry) {
        throw new Error('No registry is connected.');
      }
      const params = (message.params || {}) as { authData?: Record<string, unknown> };
      const registryPing = await Core.RegistryProvider.registry[selectedRegistry!.index].ping();
      const result = await authenticateRegistry(
        params.authData || {},
        registryPing.authentication_type
      );
      send({ id: message.id, success: true, result });
      return;
    }

    if (message.method === 'logoutRegistry') {
      if (!selectedRegistry?.aliasName) {
        throw new Error('No registry alias is connected.');
      }
      RegistryAlias.update(selectedRegistry.aliasName);
      const unauthenticatedRegistry = RegistryAlias.get(selectedRegistry.aliasName).getRegistry();
      Core.RegistryProvider.registry[selectedRegistry.index] = unauthenticatedRegistry;
      send({ id: message.id, success: true, result: undefined });
      return;
    }

    if (message.method === 'disconnectRegistry') {
      selectedRegistry = undefined;
      send({ id: message.id, success: true, result: undefined });
      return;
    }

    if (message.method === 'checkSystemConnection') {
      let connected = false;
      if (Core.SystemConnector.systemConnector) {
        connected = await Core.SystemConnector.checkConnection().catch(() => false);
      }
      send({ id: message.id, success: true, result: connected });
      return;
    }

    if (message.method === 'disconnectSystem') {
      packages = undefined;
      systemInfo = {};
      dashboardData = undefined;
      applicationInfo = {
        ...applicationInfo,
        systemName: undefined,
        systemDependencies: [],
      };
      if (initialized) {
        await Core.SystemConnector.closeConnection().catch(() => undefined);
        Core.SystemConnector.systemConnector = undefined as any;
      }
      send({ id: message.id, success: true, result: undefined });
      return;
    }

    if (message.method === 'getDashboardData') {
      const params = (message.params || {}) as DashboardDataOptions;
      const dashboardData = await getDashboardData(params);
      send({ id: message.id, success: true, result: dashboardData });
      return;
    }

    if (message.method === 'compareDashboardSystem') {
      const comparison = await compareDashboardSystem();
      send({ id: message.id, success: true, result: comparison });
      return;
    }

    if (message.method === 'getPackageDirtyEntries') {
      const params = (message.params || {}) as PackageDirtyEntriesPayload;
      const dirtyEntries = await getPackageDirtyEntries(params);
      send({ id: message.id, success: true, result: dirtyEntries });
      return;
    }

    if (message.method === 'getPackageDiff') {
      const params = (message.params || {}) as PackageDiffPayload;
      send({ id: message.id, success: true, result: await getPackageDiff(params) });
      return;
    }

    if (message.method === 'cancelPackageDiff') {
      cancelPackageDiff((message.params || {}) as PackageDiffPayload);
      send({ id: message.id, success: true });
      return;
    }

    if (message.method === 'changelog') {
      const params = (message.params || {}) as PackageChangelogPayload;
      send({ id: message.id, success: true, result: await changelog(params) });
      return;
    }

    if (message.method === 'registrySearch') {
      const params = (message.params || {}) as RegistrySearchPayload;
      send({ id: message.id, success: true, result: await registrySearch(params) });
      return;
    }

    if (message.method === 'registryPackageInfo') {
      const params = (message.params || {}) as RegistryPackagePayload;
      send({ id: message.id, success: true, result: await registryPackageInfo(params) });
      return;
    }

    if (message.method === 'registryReadme') {
      const params = (message.params || {}) as RegistryPackagePayload;
      send({ id: message.id, success: true, result: await registryReadme(params) });
      return;
    }

    if (message.method === 'registryLicense') {
      const params = (message.params || {}) as RegistryPackagePayload;
      send({ id: message.id, success: true, result: await registryLicense(params) });
      return;
    }

    if (message.method === 'registryManifest') {
      const params = (message.params || {}) as RegistryPackagePayload;
      send({ id: message.id, success: true, result: await registryManifest(params) });
      return;
    }

    if (message.method === 'registryNamespace') {
      const params = (message.params || {}) as RegistryPackagePayload;
      send({ id: message.id, success: true, result: await registryNamespace(params) });
      return;
    }

    if (message.method === 'registryContent') {
      const params = (message.params || {}) as RegistryPackagePayload;
      workerLogger.resetCommandError();
      send({ id: message.id, success: true, result: await registryContent(params) });
      return;
    }

    if (message.method === 'executeCommand') {
      const params = (message.params || {}) as { command?: string; args?: Record<string, unknown> };
      const command = params.command || '';
      const updatedPackageName = command === 'update' ? params.args?.package : undefined;
      const updatesTrmSystemPackage = isTrmSystemPackage(updatedPackageName);
      // TRM system packages come from their own registry, regardless of the registry selected in the GUI.
      const registry = updatesTrmSystemPackage
        ? packages?.find(p => p.compareName(String(updatedPackageName).trim()) && !isLocalPackage(p))?.registry ?? Core.RegistryProvider.getRegistry()
        : selectedRegistry ? Core.RegistryProvider.registry[selectedRegistry.index] : undefined;
      workerLogger.resetCommandError();
      var commandError: string | undefined;
      try {
        await runCommandHandler(command, params.args || {}, {
          registry,
          systemPackages: packages,
        });
      } catch (err: unknown) {
        commandError = workerLogger.getCommandError() ?? (err instanceof Error ? err.message : String(err));
      } finally {
        // Extra guard: retry SAP action locks the command could not release (never throws).
        if (Core.SystemConnector.systemConnector) {
          await Core.releaseOpenActionLocks();
        }
      }
      send({
        id: message.id,
        success: true,
        result: commandError
          ? { success: false, exitCode: 1, error: commandError }
          : { success: true, exitCode: 0 },
      });
      return;
    }

    if (message.method === 'shutdown') {
      if (initialized) {
        await Core.SystemConnector.closeConnection().catch(() => undefined);
      }
      send({ id: message.id, success: true, result: undefined });
      process.exit(0);
    }
  } catch (err: unknown) {
    send({ id: message.id, success: false, error: err instanceof Error ? err.message : String(err) });
  }
}

process.on('message', (message: HostToWorkerMessage) => {
  if ('type' in message && message.type === 'inquirer-response') {
    workerInquirer.resolve(message);
    return;
  }
  if ('type' in message && message.type === 'value-help-request') {
    void workerInquirer.handleValueHelp(message);
    return;
  }

  void handleRequest(message as WorkerRequest);
});

function exitFatal(err: unknown): void {
  const error = formatError(err);
  process.stderr.write(`${error}\n`);
  // Exit only after the IPC message is flushed, otherwise the host just sees "exited (1)".
  const exit = () => process.exit(1);
  if (!process.send || !process.connected) return exit();
  setTimeout(exit, 1_000).unref();
  process.send({ type: 'fatal', error } satisfies WorkerToHostMessage, () => exit());
}

process.on('uncaughtException', exitFatal);
process.on('unhandledRejection', exitFatal);
