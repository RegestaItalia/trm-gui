import type { ValueHelpContext, ValueHelpPage } from 'trm-commons';
import type {
  CommandMetadata,
  ConnectRegistryResponse,
  ConnectSystemResponse,
  CompareDashboardSystemResponse,
  DashboardData,
  RegistryAliasData,
  PackageDirtyEntriesData,
  PackageDiffData,
  SystemAliasData,
  SettingsData,
} from '../../shared/ipc-types';

export interface WorkerRequest {
  id: number;
  method:
    | 'initialize'
    | 'getSoftwareUpdate'
    | 'getApplicationInfo'
    | 'refreshSoftwareUpdate'
    | 'getCommandMetadata'
    | 'getRegistryAliasCount'
    | 'getSettings'
    | 'setSetting'
    | 'getSystemAliases'
    | 'getRegistryAliases'
    | 'connectSystem'
    | 'checkSystemConnection'
    | 'disconnectSystem'
    | 'connectRegistry'
    | 'loginRegistry'
    | 'logoutRegistry'
    | 'disconnectRegistry'
    | 'getDashboardData'
    | 'compareDashboardSystem'
    | 'getPackageDirtyEntries'
    | 'changelog'
    | 'getPackageDiff'
    | 'cancelPackageDiff'
    | 'registrySearch'
    | 'registryPackageInfo'
    | 'registryReadme'
    | 'registryLicense'
    | 'registryManifest'
    | 'registryNamespace'
    | 'registryContent'
    | 'executeCommand'
    | 'shutdown';
  params?: unknown;
}

export interface WorkerResponse {
  id: number;
  success: boolean;
  result?: unknown;
  error?: string;
}

export interface WorkerLoggerMessage {
  type: 'logger';
  method: string;
  args: unknown[];
}

export interface WorkerInquirerRequest {
  type: 'inquirer-request';
  id: number;
  question: unknown;
}

export interface WorkerInquirerResponse {
  type: 'inquirer-response';
  id: number;
  success: boolean;
  result?: unknown;
  error?: string;
}

export interface WorkerInquirerPrefixMessage {
  type: 'inquirer-prefix';
  action: 'set' | 'remove';
  prefix: string;
}

export interface WorkerValueHelpRequest {
  type: 'value-help-request';
  id: number;
  valueHelpId: string;
  ctx: ValueHelpContext;
}

export interface WorkerValueHelpResponse {
  type: 'value-help-response';
  id: number;
  success: boolean;
  result?: ValueHelpPage;
  error?: string;
}

export interface WorkerFatalMessage {
  type: 'fatal';
  error: string;
}

export type WorkerToHostMessage = WorkerResponse | WorkerLoggerMessage | WorkerInquirerRequest | WorkerInquirerPrefixMessage | WorkerValueHelpResponse | WorkerFatalMessage;
export type HostToWorkerMessage = WorkerRequest | WorkerInquirerResponse | WorkerValueHelpRequest;

export type WorkerConnectSystemResult = ConnectSystemResponse;
export type WorkerConnectRegistryResult = ConnectRegistryResponse;
export type WorkerDashboardData = DashboardData;
export type WorkerCompareDashboardSystemResult = CompareDashboardSystemResponse;
export type WorkerPackageDirtyEntriesData = PackageDirtyEntriesData;
export type WorkerPackageDiffData = PackageDiffData;
export type WorkerSettingsData = SettingsData;
export type WorkerCommandMetadata = CommandMetadata[];
export type WorkerSystemAliasData = SystemAliasData[];
export type WorkerRegistryAliasData = RegistryAliasData[];
