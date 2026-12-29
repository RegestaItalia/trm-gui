import type { ReleaseDiffReport } from './releaseDiff';

import type { Message } from 'trm-registry-types';
import type { QuestionUiDescriptor, ValueHelpContext, ValueHelpDescriptor, ValueHelpPage } from 'trm-commons';

export const IPC_CHANNELS = {
  EXECUTE_COMMAND: 'trm:execute-command',
  COMMAND_STATE: 'trm:command-state',
  INQUIRER_QUESTION: 'trm:inquirer-question',
  INQUIRER_ANSWER: 'trm:inquirer-answer',
  INQUIRER_CANCEL: 'trm:inquirer-cancel',
  INQUIRER_PREFIX: 'trm:inquirer-prefix',
  INQUIRER_SEARCH: 'trm:inquirer-search',
  INQUIRER_VALUE_HELP: 'trm:inquirer-value-help',
  INQUIRER_VALIDATION_ERROR: 'trm:inquirer-validation-error',
  INQUIRER_RESOLVED: 'trm:inquirer-resolved',
  LOGGER_EVENT: 'trm:logger-event',
  LOGGER_PREFIX: 'trm:logger-prefix',
  MARK_LOG_FILE_SAVED: 'trm:mark-log-file-saved',
  GET_STARTUP_LOG_SESSION: 'trm:get-startup-log-session',
  GET_SOFTWARE_UPDATE: 'trm:get-software-update',
  GET_APPLICATION_INFO: 'trm:get-application-info',
  DOWNLOAD_SOFTWARE_UPDATE: 'trm:download-software-update',
  SOFTWARE_UPDATE_PROGRESS: 'trm:software-update-progress',
  GET_COMMAND_METADATA: 'trm:get-command-metadata',
  GET_SETTINGS: 'trm:get-settings',
  SET_SETTING: 'trm:set-setting',
  GET_SYSTEM_ALIASES: 'trm:get-system-aliases',
  GET_REGISTRY_ALIASES: 'trm:get-registry-aliases',
  PICK_FILE: 'trm:pick-file',
  FILE_EXISTS: 'trm:file-exists',
  WRITE_TEXT_FILE: 'trm:write-text-file',
  CONNECT_SYSTEM: 'trm:connect-system',
  DISCONNECT_SYSTEM: 'trm:disconnect-system',
  SYSTEM_CONNECTION_LOST: 'trm:system-connection-lost',
  CONNECT_REGISTRY: 'trm:connect-registry',
  LOGIN_REGISTRY: 'trm:login-registry',
  LOGOUT_REGISTRY: 'trm:logout-registry',
  DISCONNECT_REGISTRY: 'trm:disconnect-registry',
  GET_REGISTRY_ALIAS_COUNT: 'trm:get-registry-alias-count',
  GET_DASHBOARD_DATA: 'trm:get-dashboard-data',
  COMPARE_DASHBOARD_SYSTEM: 'trm:compare-dashboard-system',
  GET_PACKAGE_DIRTY_ENTRIES: 'trm:get-package-dirty-entries',
  GET_PACKAGE_CHANGELOG: 'trm:get-package-changelog',
  GET_PACKAGE_DIFF: 'trm:get-package-diff',
  CANCEL_PACKAGE_DIFF: 'trm:cancel-package-diff',
  REGISTRY_SEARCH: 'trm:registry-search',
  REGISTRY_PACKAGE_INFO: 'trm:registry-package-info',
  REGISTRY_README: 'trm:registry-readme',
  REGISTRY_LICENSE: 'trm:registry-license',
  REGISTRY_MANIFEST: 'trm:registry-manifest',
  REGISTRY_NAMESPACE: 'trm:registry-namespace',
  REGISTRY_CONTENT: 'trm:registry-content',
  WINDOW_CONTROL: 'trm:window-control',
} as const;

export type WindowControlAction = 'minimize' | 'maximize' | 'close';

/**
 * Context of a question (trm-commons Question.details), shown above it in a scrollable box.
 */
export interface WireQuestionDetails {
  title?: string;
  text?: string;
  table?: { header: string[]; data: string[][] };
}

export interface WireQuestion {
  id: string;
  question: {
    type: 'confirm' | 'input' | 'list' | 'editor' | 'password' | 'select' | 'search' | 'changelog';
    message: string;
    name: string;
    default?: unknown;
    choices?: Array<{ name: string; value: unknown }>;
    pageSize?: number;
    required?: boolean;
    hasSource: boolean;
    ui?: QuestionUiDescriptor;
    valueHelp?: ValueHelpDescriptor;
    details?: WireQuestionDetails;
  };
}

export interface InquirerAnswerPayload {
  id: string;
  answer: unknown;
}

export interface InquirerPrefixPayload {
  prefix: string;
  action: 'set' | 'remove';
}

export interface InquirerSearchPayload {
  id: string;
  term: string;
}

export interface InquirerSearchResponse {
  results: Array<{ name: string; value: unknown }>;
}

export interface InquirerValueHelpPayload {
  valueHelpId: string;
  ctx: ValueHelpContext;
}

export type InquirerValueHelpResponse = ValueHelpPage;

export interface InquirerValidationErrorPayload {
  id: string;
  message: string;
}

export interface InquirerResolvedPayload {
  id: string;
}

/**
 * Progress of a transport request operation polled until it ends (trm-commons `TransportProgress`, without
 * its CLI text): every check of the same operation updates one loading entry.
 */
export interface LoggerTransportProgress {
  trkorr: string;
  action: 'import' | 'release';
  /** when the operation started waiting (epoch milliseconds) */
  started: number;
  /** current step, as told by the system (tp import status message) */
  step?: string;
  /** system time (HH:MM:SS) of the last step change, set when it didn't change since the previous check */
  unchangedSince?: string;
}

export interface LoggerEventPayload {
  id: string;
  type: 'loading' | 'success' | 'error' | 'warning' | 'info' | 'log'
    | 'table' | 'tree' | 'registryResponse' | 'msgty'
    | 'progressbar' | 'forceStop';
  text?: string;
  timestamp: number;
  header?: string[];
  data?: string[][];
  response?: unknown;
  treeData?: unknown;
  debug?: boolean;
  /** Message flagged as important: kept visible in the action result. */
  important?: boolean;
  progress?: {
    action: 'start' | 'update' | 'stop';
    format: string;
    glue: string;
    current?: number;
    total?: number;
    text?: string;
    payload?: unknown;
    multibar?: boolean;
    bars?: Array<{
      id: string;
      action: 'start' | 'update' | 'stop';
      current?: number;
      total?: number;
      payload?: unknown;
    }>;
  };
  /** Set on loading entries of a polled transport operation, updated in place at every check. */
  transport?: LoggerTransportProgress;
  logSessionId?: string;
  logFilePath?: string;
}

export interface StartupLogSessionPayload {
  session: {
    id: string;
    action: string;
    startTime: number;
    endTime?: number;
    status: 'running' | 'completed' | 'error' | 'cancelled';
    logSessionId?: string;
    logFilePath?: string;
    saved?: boolean;
  };
  entries: LoggerEventPayload[];
}

export interface SoftwareUpdateInfo {
  currentVersion: string;
  latestVersion?: string;
  changelog?: string;
  /** A short-lived URL to the platform installer for this release. */
  downloadLink?: string;
  /** Base64-encoded SHA-512 digest of the installer. */
  checksum?: string;
  isLatest: boolean;
  updateAvailable: boolean;
}

export interface ApplicationDependencyInfo {
  name: string;
  requiredVersion?: string;
  installedVersion?: string;
}

export interface ApplicationPluginInfo {
  name: string;
  version?: string;
}

export interface ApplicationInfo {
  guiVersion: string;
  dependencies: ApplicationDependencyInfo[];
  systemName?: string;
  systemDependencies: ApplicationDependencyInfo[];
  plugins: ApplicationPluginInfo[];
}

export interface SoftwareUpdateDownloadProgress {
  percent: number;
  transferred: number;
  total: number;
}

export interface SoftwareUpdateDownloadResult {
  cancelled: boolean;
}

export interface ExecuteCommandPayload {
  command: string;
  args: Record<string, unknown>;
}

export interface ExecuteCommandResponse {
  success: boolean;
  exitCode: number;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export type CommandControlType =
  | 'text-input'
  | 'password-input'
  | 'number-input'
  | 'checkbox'
  | 'select'
  | 'multiselect'
  | 'file-picker'
  | 'textarea'
  | 'transport-layer-picker'
  | 'transport-target-picker'
  | 'sap-package-picker';

export interface CommandValueChoice {
  label: string;
  value: string | number | boolean;
  description?: string;
}

export interface CommandFieldMetadata {
  name: string;
  cliName?: string;
  label: string;
  description: string;
  required: boolean;
  control: CommandControlType;
  pickerType?: 'input' | 'output';
  defaultValue?: unknown;
  /** Default value in the GUI, when it differs from the CLI one (`defaultValue`). */
  guiDefaultValue?: unknown;
  choices?: CommandValueChoice[];
  placeholder?: string;
  multiple?: boolean;
  sensitive?: boolean;
  guiRelevant?: boolean;
  negated?: boolean;
}

export interface CommandArgumentMetadata extends CommandFieldMetadata {
  kind: 'argument';
  position: number;
}

export interface CommandOptionMetadata extends CommandFieldMetadata {
  kind: 'option';
  flags: string;
}

export type CommandGroup = 'package' | 'registry' | 'system' | 'utility';

export interface CommandMetadata {
  id: string;
  command: string;
  subcommand?: string;
  aliases?: string[];
  title: string;
  group: CommandGroup;
  groupPriority?: number;
  guiRelevant?: boolean;
  description: string;
  longDescription?: string;
  icon: string;
  arguments: CommandArgumentMetadata[];
  options: CommandOptionMetadata[];
  requirements: {
    requiresConnection?: boolean;
    requiresRegistry?: boolean;
    requiresTrmDependencies?: boolean;
    [key: string]: unknown;
  };
}

export interface ConnectSystemResponse {
  success: boolean;
  name?: string;
  alias?: string;
  type?: string;
  user?: string;
  client?: string;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface ConnectSystemPayload {
  alias?: string;
}

export interface ConnectRegistryResponse {
  success: boolean;
  user?: string;
  name?: string;
  authType?: string;
  messages?: Message[];
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface ConnectRegistryPayload {
  alias?: string;
}

export interface SettingsData {
  loggerType?: string;
  logOutputFolder?: string;
  cliUpdateCheckCache?: number;
  npmGlobalPath?: string;
  guiRegistryAutoConnect?: boolean;
  guiRegistryAutoConnectAlias?: string;
  guiSystemAutoConnect?: boolean;
  guiSystemAutoConnectAlias?: string;
  guiSystemUpdateCheck?: boolean;
  sapLandscape?: string;
  r3transDocker?: boolean;
  r3transDockerName?: string;
  telemetry?: boolean;
  fullLogOnSystem?: boolean;
  [key: string]: string | number | boolean | undefined;
}

export interface SetSettingPayload {
  key: string;
  value: string;
}

export interface PickFileResponse {
  canceled: boolean;
  filePath?: string;
}

export interface PickFileOptions {
  extensions?: string[];
  pickerType?: 'input' | 'output' | 'save';
  defaultName?: string;
}

export interface WriteTextFilePayload {
  filePath: string;
  content: string;
}

export interface DashboardData {
  connected: boolean;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
  name?: string;
  packages?: Array<{
    name: string;
    registryName: string;
    version: string;
    sapPackage: string;
    installTransportRequest: string;
    manifest: unknown;
    dirty: boolean;
    registryStatusChecked?: boolean;
    foundInRegistry?: boolean;
    latestInstalled?: boolean;
    latestInRegistry?: string;
    /** Newest registry release accepted by every installed package that depends on this package. */
    latestAllowedVersion?: string;
    /** A newer registry release exists, but no newer release is accepted by all installed dependants. */
    updateBlocked?: boolean;
    blockingDependants?: Array<{
      name: string;
      range: string;
    }>;
    /** Installed packages that depend on this package with a range the installed release doesn't satisfy. */
    conflictingDependants?: Array<{
      name: string;
      range: string;
    }>;
  }>;
  totalPackages?: number;
  dirtyPackages?: number;
  updatesAvailable?: number;
  /** Newer trm-server/trm-rest releases available for the connected system. */
  systemUpdates?: SystemPackageUpdateInfo[];
}

/**
 * How important a trm-server/trm-rest update is:
 * - `required`: the installed trm-server is outside the range trm-core requires;
 * - `major`/`minor`: optional feature release;
 * - `patch`: optional, low-importance release that can be safely skipped.
 */
export type SystemPackageUpdateType = 'required' | 'major' | 'minor' | 'patch';

export interface SystemPackageUpdateInfo {
  name: string;
  currentVersion: string;
  latestVersion: string;
  changelog?: string;
  updateType: SystemPackageUpdateType;
  /** trm-server range required by the installed trm-core, set when `updateType` is `required`. */
  requiredServerRange?: string;
}

export interface DashboardDataOptions {
  refresh?: boolean;
  registryPackageNames?: string[];
  /** Show packages installed from the local (file system) registry. Omitted keeps the current choice. */
  includeLocals?: boolean;
}

export interface DashboardComparisonPackage {
  name: string;
  registryName: string;
  version: string;
}

export interface DashboardComparisonSystem {
  destination: string;
  packages: DashboardComparisonPackage[];
}

export interface CompareDashboardSystemResponse {
  success: boolean;
  system?: DashboardComparisonSystem;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface SystemAliasData {
  alias: string;
  type: string;
}

export interface RegistryAliasData {
  alias: string;
  endpointUrl?: string;
}

export interface PackageDirtyEntriesPayload {
  packageName: string;
}

export interface PackageChangelogPayload {
  packageName: string;
  registryName: string;
}

export interface PackageDiffPayload {
  packageName: string;
  registryName: string;
  /** Older release (the installed version). */
  from: string;
  /** Newer release (the latest in the registry). */
  to: string;
}

export interface PackageDiffData {
  success: boolean;
  packageName: string;
  from: string;
  to: string;
  report?: ReleaseDiffReport;
  error?: string;
  /** Registry error code, e.g. PRO_PLAN_REQUIRED, diff_too_large, diff_unavailable. */
  errorCode?: string;
  /** The registry compares releases only for accounts with an active Pro plan (or a login). */
  proPlanRequired?: boolean;
  /** The comparison was cancelled (the Compare page was left) before the registry finished it. */
  cancelled?: boolean;
  logSessionId?: string;
  logFilePath?: string;
}

/* Registry navigation (optional registry capability): plain DTOs mirroring trm-registry-types. */

export type RegistrySearchSort = 'relevance' | 'downloads' | 'name' | 'updated';

export interface RegistrySearchPayload {
  /** Free text query. */
  q?: string;
  keywords?: string[];
  maintainers?: string[];
  /** Organizations, without `@`. */
  organizations?: string[];
  sort?: RegistrySearchSort;
  /** 1-based page number. */
  page?: number;
  /** Page size (maximum 25). */
  limit?: number;
}

export interface RegistryMaintainerData {
  name: string;
  type: 'organization' | 'user';
}

export interface RegistrySearchItemData {
  name: string;
  version: string;
  description?: string;
  license?: string;
  maintainers: RegistryMaintainerData[];
  /** ISO 8601 release date. */
  releaseDate: string;
  downloads: number;
  private: boolean;
}

export interface RegistrySearchData {
  /** Matching packages across all pages. */
  total: number;
  page: number;
  limit: number;
  results: RegistrySearchItemData[];
}

export interface RegistryPackagePayload {
  /** Full package name, e.g. `@org/name` or `name`. */
  name: string;
  /** Version or dist-tag; defaults to `latest`. */
  version?: string;
}

export interface RegistryPackageInfoData {
  name: string;
  version: string;
  description?: string;
  license?: string;
  /** ISO 8601 release date. */
  releaseDate: string;
  private: boolean;
  deprecated: boolean;
  deprecatedMessage?: string;
  website?: string;
  git?: string;
  keywords: string[];
  maintainers: RegistryMaintainerData[];
  downloads: number;
  versions: string[];
  /** ISO 8601 publish date of each version. */
  versionDates: Record<string, string>;
  yankedVersions: string[];
  distTags: Record<string, string>;
  dependencies: Array<{ name: string; version: string }>;
  hasNamespace: boolean;
  /** Whether the release ships a LICENSE or NOTICE text (always `false` on registries without license texts). */
  hasLicenseFiles: boolean;
}

export interface RegistryReadmeData {
  name: string;
  version: string;
  /** Markdown source, `null` when the release has no README. */
  readme: string | null;
}

export interface RegistryLicenseData {
  name: string;
  version: string;
  /** Plain text of the LICENSE file, `null` when the release has none. */
  licenseText: string | null;
  /** Plain text of the NOTICE file, `null` when the release has none. */
  noticeText: string | null;
}

export interface RegistryManifestData {
  name: string;
  version: string;
  manifest: Record<string, unknown>;
}

export interface RegistryNamespaceData {
  namespace: string;
  descriptions: Array<{ language: string; description: string; owner?: string }>;
}

/** Output of the `content` command (run with `full`) for a package release. */
export interface RegistryContentData {
  /** Tree logged by the command: one tab per transport table, rendered as a tree table. */
  tree: unknown;
  /** Transports of the release, as logged by the command. */
  transports?: { header: string[]; data: string[][] };
}

/** Outcome of a registry navigation primitive. */
export type RegistryNavigationResult<T> = (
  | { status: 'ok'; data: T }
  | { status: 'unsupported'; feature: string }
  | { status: 'notFound' }
  | { status: 'error'; message: string }
) & {
  logSessionId?: string;
  logFilePath?: string;
};

export interface PackageDirtyEntryData {
  trkorr: string;
  pgmid: string;
  object: string;
  objName: string;
  as4Text: string;
}

export interface PackageDirtyEntriesData {
  success: boolean;
  packageName: string;
  registryName?: string;
  entries: PackageDirtyEntryData[];
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface CommandStatePayload {
  state: 'idle' | 'running' | 'waiting-question' | 'completed' | 'error';
  command?: string;
  error?: string;
  logSessionId?: string;
  logFilePath?: string;
}

export interface ElectronAPI {
  executeCommand: (payload: ExecuteCommandPayload) => Promise<ExecuteCommandResponse>;
  getCommandMetadata: () => Promise<CommandMetadata[]>;
  sendInquirerAnswer: (id: string, answer: unknown) => void;
  cancelInquirer: (id: string) => void;
  searchInquirer: (id: string, term: string) => Promise<InquirerSearchResponse>;
  inquirerValueHelp: (payload: InquirerValueHelpPayload) => Promise<InquirerValueHelpResponse>;
  connectSystem: (payload?: ConnectSystemPayload) => Promise<ConnectSystemResponse>;
  disconnectSystem: () => void;
  connectRegistry: (payload?: ConnectRegistryPayload) => Promise<ConnectRegistryResponse>;
  loginRegistry: () => Promise<ConnectRegistryResponse>;
  logoutRegistry: () => Promise<void>;
  disconnectRegistry: () => void;
  getRegistryAliasCount: () => Promise<number>;
  getSettings: () => Promise<SettingsData>;
  setSetting: (key: string, value: string) => Promise<void>;
  pickFile: (options?: PickFileOptions) => Promise<PickFileResponse>;
  fileExists: (filePath: string) => Promise<boolean>;
  writeTextFile: (payload: WriteTextFilePayload) => Promise<{ success: boolean; error?: string }>;
  getDashboardData: (options?: DashboardDataOptions) => Promise<DashboardData>;
  compareDashboardSystem: () => Promise<CompareDashboardSystemResponse>;
  getPackageDirtyEntries: (payload: PackageDirtyEntriesPayload) => Promise<PackageDirtyEntriesData>;
  getPackageChangelog: (payload: PackageChangelogPayload) => Promise<string>;
  getPackageDiff: (payload: PackageDiffPayload) => Promise<PackageDiffData>;
  /** Stops waiting for a running comparison of the same package and releases. */
  cancelPackageDiff: (payload: PackageDiffPayload) => void;
  registrySearch: (payload: RegistrySearchPayload) => Promise<RegistryNavigationResult<RegistrySearchData>>;
  registryPackageInfo: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryPackageInfoData>>;
  registryReadme: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryReadmeData>>;
  registryLicense: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryLicenseData>>;
  registryManifest: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryManifestData>>;
  registryNamespace: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryNamespaceData>>;
  registryContent: (payload: RegistryPackagePayload) => Promise<RegistryNavigationResult<RegistryContentData>>;
  getSystemAliases: () => Promise<SystemAliasData[]>;
  getRegistryAliases: () => Promise<RegistryAliasData[]>;
  markLogFileSaved: (sessionId: string) => Promise<{ success: boolean; error?: string }>;
  getStartupLogSession: () => Promise<StartupLogSessionPayload | null>;
  getSoftwareUpdate: () => Promise<SoftwareUpdateInfo>;
  getApplicationInfo: () => Promise<ApplicationInfo>;
  downloadSoftwareUpdate: () => Promise<SoftwareUpdateDownloadResult>;
  onSoftwareUpdateProgress: (callback: (progress: SoftwareUpdateDownloadProgress) => void) => () => void;
  onSystemConnectionLost: (callback: () => void) => () => void;
  platform: NodeJS.Platform;
  windowControl: (action: WindowControlAction) => void;
  onCommandState: (callback: (payload: CommandStatePayload) => void) => () => void;
  onInquirerQuestion: (callback: (payload: WireQuestion) => void) => () => void;
  onInquirerPrefix: (callback: (payload: InquirerPrefixPayload) => void) => () => void;
  onInquirerValidationError: (callback: (payload: InquirerValidationErrorPayload) => void) => () => void;
  onInquirerResolved: (callback: (payload: InquirerResolvedPayload) => void) => () => void;
  onLoggerEvent: (callback: (payload: LoggerEventPayload) => void) => () => void;
  onLoggerPrefix: (callback: (payload: InquirerPrefixPayload) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
