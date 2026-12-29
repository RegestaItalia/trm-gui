/**
 * Release diff report shown by the Compare page: the registry's `trm.transport-log-diff`
 * report as returned by trm-core `registry.diff()`. Only rendered properties are typed.
 */

export type ReleaseDiffStatus = 'added' | 'removed' | 'modified' | 'unchanged' | 'indeterminate';

export interface ReleaseDiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: Array<{ kind: 'context' | 'delete' | 'add'; oldLine: number | null; newLine: number | null; text: string }>;
}

export interface ReleaseDiffTableRow {
  status: 'added' | 'removed' | 'modified';
  key: Record<string, unknown> | null;
  count?: number;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  fields?: Array<{ field: string; before: unknown; after: unknown }>;
}

export interface ReleaseDiffEntry {
  id: string;
  objectId: string;
  kind: string;
  name: string;
  status: Exclude<ReleaseDiffStatus, 'unchanged'>;
  fidelity?: 'exact' | 'rendered';
  hunks?: ReleaseDiffHunk[];
  rows?: ReleaseDiffTableRow[];
  keyMode?: 'primary-key' | 'multiset';
  added?: unknown[];
  removed?: unknown[];
  before?: unknown;
  after?: unknown;
  omission?: { reason: string; detailBytes: number };
  changeSummary?: Record<string, unknown>;
}

export interface ReleaseDiffObject {
  id: string;
  type: string;
  name: string;
  status: ReleaseDiffStatus;
  entryIds: string[];
  fidelity?: 'exact' | 'rendered';
}

export interface ReleaseDiffReport {
  format: 'trm.transport-log-diff';
  version: number;
  comparison?: { detailPolicy?: { mode?: string; omittedEntries?: number } };
  before?: { coverage?: { completeLogs?: boolean } };
  after?: { coverage?: { completeLogs?: boolean } };
  summary: { objects: Partial<Record<ReleaseDiffStatus, number>>; changedEntries: number };
  objects: ReleaseDiffObject[];
  entries: ReleaseDiffEntry[];
}

/** Progress bar payload the worker sends while the registry computes a release diff. */
export interface ReleaseDiffProgressPayload {
  /** Identifies the comparison (see {@link releaseDiffKey}) so the Compare page picks its own progress bar. */
  releaseDiff: string;
  message: string;
}

/** Identifier of a comparison between two releases of a package. */
export function releaseDiffKey(params: { packageName?: string; registryName?: string; from?: string; to?: string }): string {
  return [params.registryName, params.packageName, params.from, params.to].map(value => value?.trim() || '').join('|');
}
