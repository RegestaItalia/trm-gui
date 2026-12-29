import type { ReactNode } from 'react';
import { AlertTriangle, Info, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RegistryNavigationResult } from '../../shared/ipc-types';

/** Name of a registry feature in "This registry doesn't provide the package ..." messages. */
const FEATURE_LABEL: Record<string, string> = {
  readme: 'README',
  license: 'license',
  manifest: 'manifest',
  content: 'content',
  namespace: 'namespace',
};

export function InlineNotice({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'error' }): JSX.Element {
  return (
    <div className={`flex items-start gap-2 rounded-md border px-4 py-3 text-sm ${tone === 'error'
      ? 'border-destructive/30 bg-destructive/5 text-destructive'
      : 'border-border bg-muted/30 text-muted-foreground'}`}
    >
      {tone === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <Info size={16} className="mt-0.5 shrink-0" />}
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

/** Notice for a registry read that didn't succeed; `null` when it did. */
export function ResultNotice({ result, onRetry }: { result: RegistryNavigationResult<unknown>; onRetry: () => void }): JSX.Element | null {
  if (result.status === 'ok') return null;
  if (result.status === 'unsupported') {
    return <InlineNotice>This registry doesn&apos;t provide the package {FEATURE_LABEL[result.feature] ?? result.feature}.</InlineNotice>;
  }
  if (result.status === 'notFound') {
    return <InlineNotice>Not found for this release.</InlineNotice>;
  }
  return (
    <InlineNotice tone="error">
      <p>{result.message}</p>
      <Button type="button" size="sm" variant="outline" className="mt-2" onClick={onRetry}>
        <RefreshCw size={14} />
        Retry
      </Button>
    </InlineNotice>
  );
}
