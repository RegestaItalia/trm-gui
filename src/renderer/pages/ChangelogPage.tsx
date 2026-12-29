import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { ReadmeRenderer } from '../components/ReadmeRenderer';

interface ChangelogLocationState {
  packageName?: string;
  registryName?: string;
}

function readState(locationState: unknown): ChangelogLocationState {
  if (locationState) return locationState as ChangelogLocationState;
  try {
    return JSON.parse(window.sessionStorage.getItem('trm:selected-package-changelog') || '{}') as ChangelogLocationState;
  } catch {
    return {};
  }
}

function ChangelogSkeleton(): JSX.Element {
  return (
    <div className="space-y-4 rounded-md border border-border bg-card p-5">
      <Skeleton className="h-7 w-2/5" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="mt-7 h-6 w-1/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-10/12" />
    </div>
  );
}

export function ChangelogPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useMemo(() => readState(location.state), [location.state]);
  const [changelog, setChangelog] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadChangelog = useCallback(async () => {
    if (!state.packageName || !state.registryName) {
      setError('Package or registry unavailable.');
      return;
    }

    setChangelog(null);
    setError(null);
    try {
      setChangelog(await window.electronAPI.getPackageChangelog({
        packageName: state.packageName,
        registryName: state.registryName,
      }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [state.packageName, state.registryName]);

  useEffect(() => {
    void loadChangelog();
  }, [loadChangelog]);

  if (!state.packageName || !state.registryName) {
    return (
      <>
        <div className="flex h-full items-center justify-center pb-20">
          <h2 className="text-xl font-semibold">Package or registry unavailable</h2>
        </div>
        <FloatingActionFooter onBack={() => navigate('/')} />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 items-center">
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{state.packageName}</h2>
      </div>

      <div className="min-h-0 flex-1 overflow-auto pb-20">
        {changelog === null && !error ? (
          <ChangelogSkeleton />
        ) : error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : (
          <div className="min-h-[420px] rounded-md border border-border bg-card p-5">
            <ReadmeRenderer content={changelog || ''} />
          </div>
        )}
      </div>
      <FloatingActionFooter onBack={() => navigate(-1)} />
    </div>
  );
}
