import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-types';
import type {
  ExecuteCommandPayload,
  CommandStatePayload,
  WireQuestion,
  InquirerPrefixPayload,
  InquirerValidationErrorPayload,
  InquirerResolvedPayload,
  LoggerEventPayload,
  InquirerSearchResponse,
  InquirerValueHelpPayload,
  InquirerValueHelpResponse,
  CommandMetadata,
  DashboardData,
  DashboardDataOptions,
  CompareDashboardSystemResponse,
  RegistryAliasData,
  PackageDirtyEntriesData,
  PackageDirtyEntriesPayload,
  PackageChangelogPayload,
  PackageDiffData,
  PackageDiffPayload,
  ExecuteCommandResponse,
  ConnectSystemResponse,
  ConnectSystemPayload,
  ConnectRegistryResponse,
  ConnectRegistryPayload,
  StartupLogSessionPayload,
  SoftwareUpdateInfo,
  ApplicationInfo,
  SoftwareUpdateDownloadProgress,
  SoftwareUpdateDownloadResult,
  SettingsData,
  SystemAliasData,
  PickFileResponse,
  PickFileOptions,
  WriteTextFilePayload,
  WindowControlAction,
  RegistryNavigationResult,
  RegistrySearchPayload,
  RegistrySearchData,
  RegistryPackagePayload,
  RegistryPackageInfoData,
  RegistryLicenseData,
  RegistryReadmeData,
  RegistryManifestData,
  RegistryNamespaceData,
  RegistryContentData,
} from '../shared/ipc-types';

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,

  windowControl: (action: WindowControlAction): void => {
    ipcRenderer.send(IPC_CHANNELS.WINDOW_CONTROL, action);
  },

  executeCommand: (payload: ExecuteCommandPayload): Promise<ExecuteCommandResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXECUTE_COMMAND, payload),

  getCommandMetadata: (): Promise<CommandMetadata[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_COMMAND_METADATA),

  sendInquirerAnswer: (id: string, answer: unknown): void => {
    ipcRenderer.send(IPC_CHANNELS.INQUIRER_ANSWER, { id, answer });
  },

  cancelInquirer: (id: string): void => {
    ipcRenderer.send(IPC_CHANNELS.INQUIRER_CANCEL, { id });
  },

  searchInquirer: (id: string, term: string): Promise<InquirerSearchResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.INQUIRER_SEARCH, { id, term }),

  inquirerValueHelp: (payload: InquirerValueHelpPayload): Promise<InquirerValueHelpResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.INQUIRER_VALUE_HELP, payload),

  connectSystem: (payload?: ConnectSystemPayload): Promise<ConnectSystemResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.CONNECT_SYSTEM, payload),

  disconnectSystem: (): void => {
    ipcRenderer.send(IPC_CHANNELS.DISCONNECT_SYSTEM);
  },

  onSystemConnectionLost: (callback: () => void): (() => void) => {
    const handler = (): void => callback();
    ipcRenderer.on(IPC_CHANNELS.SYSTEM_CONNECTION_LOST, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SYSTEM_CONNECTION_LOST, handler);
  },

  connectRegistry: (payload?: ConnectRegistryPayload): Promise<ConnectRegistryResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.CONNECT_REGISTRY, payload),

  loginRegistry: (): Promise<ConnectRegistryResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.LOGIN_REGISTRY),

  logoutRegistry: (): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.LOGOUT_REGISTRY),

  disconnectRegistry: (): void => {
    ipcRenderer.send(IPC_CHANNELS.DISCONNECT_REGISTRY);
  },

  getRegistryAliasCount: (): Promise<number> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_REGISTRY_ALIAS_COUNT),

  getSettings: (): Promise<SettingsData> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),

  setSetting: (key: string, value: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_SETTING, { key, value }),

  getSystemAliases: (): Promise<SystemAliasData[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SYSTEM_ALIASES),

  getRegistryAliases: (): Promise<RegistryAliasData[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_REGISTRY_ALIASES),

  pickFile: (options?: PickFileOptions): Promise<PickFileResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.PICK_FILE, options),

  fileExists: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_EXISTS, filePath),

  writeTextFile: (payload: WriteTextFilePayload): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WRITE_TEXT_FILE, payload),

  getDashboardData: (options?: DashboardDataOptions): Promise<DashboardData> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_DASHBOARD_DATA, options),

  compareDashboardSystem: (): Promise<CompareDashboardSystemResponse> =>
    ipcRenderer.invoke(IPC_CHANNELS.COMPARE_DASHBOARD_SYSTEM),

  getPackageDirtyEntries: (payload: PackageDirtyEntriesPayload): Promise<PackageDirtyEntriesData> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PACKAGE_DIRTY_ENTRIES, payload),

  getPackageChangelog: (payload: PackageChangelogPayload): Promise<string> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PACKAGE_CHANGELOG, payload),
  getPackageDiff: (payload: PackageDiffPayload): Promise<PackageDiffData> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PACKAGE_DIFF, payload),
  cancelPackageDiff: (payload: PackageDiffPayload): void => {
    ipcRenderer.send(IPC_CHANNELS.CANCEL_PACKAGE_DIFF, payload);
  },

  registrySearch: (payload: RegistrySearchPayload): Promise<RegistryNavigationResult<RegistrySearchData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_SEARCH, payload),
  registryPackageInfo: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryPackageInfoData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_PACKAGE_INFO, payload),
  registryReadme: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryReadmeData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_README, payload),
  registryLicense: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryLicenseData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_LICENSE, payload),
  registryManifest: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryManifestData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_MANIFEST, payload),
  registryNamespace: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryNamespaceData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_NAMESPACE, payload),
  registryContent: (payload: RegistryPackagePayload): Promise<RegistryNavigationResult<RegistryContentData>> =>
    ipcRenderer.invoke(IPC_CHANNELS.REGISTRY_CONTENT, payload),

  markLogFileSaved: (sessionId: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.MARK_LOG_FILE_SAVED, { sessionId }),

  getStartupLogSession: (): Promise<StartupLogSessionPayload | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_STARTUP_LOG_SESSION),

  getSoftwareUpdate: (): Promise<SoftwareUpdateInfo> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SOFTWARE_UPDATE),

  getApplicationInfo: (): Promise<ApplicationInfo> =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_APPLICATION_INFO),

  downloadSoftwareUpdate: (): Promise<SoftwareUpdateDownloadResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_SOFTWARE_UPDATE),

  onSoftwareUpdateProgress: (callback: (progress: SoftwareUpdateDownloadProgress) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: SoftwareUpdateDownloadProgress): void => callback(progress);
    ipcRenderer.on(IPC_CHANNELS.SOFTWARE_UPDATE_PROGRESS, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.SOFTWARE_UPDATE_PROGRESS, handler);
  },

  onCommandState: (callback: (payload: CommandStatePayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: CommandStatePayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.COMMAND_STATE, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.COMMAND_STATE, handler);
  },

  onInquirerQuestion: (callback: (payload: WireQuestion) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: WireQuestion): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.INQUIRER_QUESTION, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INQUIRER_QUESTION, handler);
  },

  onInquirerPrefix: (callback: (payload: InquirerPrefixPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: InquirerPrefixPayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.INQUIRER_PREFIX, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INQUIRER_PREFIX, handler);
  },

  onInquirerValidationError: (callback: (payload: InquirerValidationErrorPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: InquirerValidationErrorPayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INQUIRER_VALIDATION_ERROR, handler);
  },

  onInquirerResolved: (callback: (payload: InquirerResolvedPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: InquirerResolvedPayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.INQUIRER_RESOLVED, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INQUIRER_RESOLVED, handler);
  },

  onLoggerEvent: (callback: (payload: LoggerEventPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: LoggerEventPayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.LOGGER_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.LOGGER_EVENT, handler);
  },

  onLoggerPrefix: (callback: (payload: InquirerPrefixPayload) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: InquirerPrefixPayload): void => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.LOGGER_PREFIX, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.LOGGER_PREFIX, handler);
  },
});
