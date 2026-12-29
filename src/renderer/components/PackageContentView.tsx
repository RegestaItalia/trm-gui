import { Skeleton } from '@/components/ui/skeleton';
import { LoggerTable } from './LoggerTable';
import { isTreeTableData, LoggerTreeTable } from './LoggerTreeTable';
import { InlineNotice, ResultNotice } from './RegistryNotices';
import type { RegistryContentData, RegistryNavigationResult } from '../../shared/ipc-types';

export interface PackageContentViewProps {
  /** Result of `registryContent`; `undefined` while it is being read. */
  result?: RegistryNavigationResult<RegistryContentData>;
  /** Identifies the release shown: a new key resets the tree table. */
  resultKey: string;
  onRetry: () => void;
}

/**
 * Content of a package release, as read by the `content` command: its transports and the tree of its
 * entries. Fills its flex column: give it a `flex min-h-0 flex-1 flex-col` slot.
 */
export function PackageContentView({ result, resultKey, onRetry }: PackageContentViewProps): JSX.Element {
  if (!result) {
    return (
      <div className="space-y-3 rounded-md border border-border bg-card p-5">
        <p className="text-sm text-muted-foreground">Downloading the release to read its content...</p>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    );
  }
  if (result.status !== 'ok') {
    return <ResultNotice result={result} onRetry={onRetry} />;
  }
  const { tree, transports } = result.data;
  return (
    <>
      {transports && transports.data.length > 0 ? (
        <div className="shrink-0">
          <LoggerTable header={transports.header} data={transports.data} className="max-h-[140px]" />
        </div>
      ) : null}
      {isTreeTableData(tree) ? (
        <LoggerTreeTable key={resultKey} data={tree} className="min-h-[320px] flex-1" />
      ) : (
        <InlineNotice>This release has no content entries.</InlineNotice>
      )}
    </>
  );
}
