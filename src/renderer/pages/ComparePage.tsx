import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink, Lock } from 'lucide-react';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { ReleaseDiffView } from '../components/ReleaseDiffView';
import { RELEASE_DIFF_PREVIEW } from '../lib/releaseDiffPreview';
import { useLogger } from '../state/LoggerContext';
import type { PackageDiffData, PackageDiffPayload } from '../../shared/ipc-types';
import { releaseDiffKey, type ReleaseDiffProgressPayload } from '../../shared/releaseDiff';

interface CompareLocationState {
  packageName?: string;
  registryName?: string;
  from?: string;
  to?: string;
}

export const COMPARE_STATE_KEY = 'trm:selected-package-compare';
const PLANS_URL = 'https://trmregistry.com/plans';

function readState(locationState: unknown): CompareLocationState {
  if (locationState) return locationState as CompareLocationState;
  try {
    return JSON.parse(window.sessionStorage.getItem(COMPARE_STATE_KEY) || '{}') as CompareLocationState;
  } catch {
    return {};
  }
}

interface CompareProgressState {
  step: number;
  steps: number;
  message: string;
}

interface PendingDiff {
  promise: Promise<PackageDiffData>;
  payload: PackageDiffPayload;
  /** Compare pages waiting on it. */
  users: number;
  cancelTimer?: number;
}

/**
 * Comparisons in flight, by {@link releaseDiffKey}. A page mounted again right away (React StrictMode)
 * waits on the running comparison instead of asking the registry for another one; once no page waits
 * on it (Back, or any other navigation away from Compare), the comparison is cancelled.
 */
const pendingDiffs = new Map<string, PendingDiff>();

function acquirePackageDiff(
  key: string,
  payload: PackageDiffPayload,
  onSettled: (result: PackageDiffData) => void,
): Promise<PackageDiffData> {
  let pending = pendingDiffs.get(key);
  if (!pending) {
    const promise = window.electronAPI.getPackageDiff(payload)
      .then(result => {
        onSettled(result);
        return result;
      })
      .finally(() => {
        if (pendingDiffs.get(key)?.promise === promise) pendingDiffs.delete(key);
      });
    pending = { promise, payload, users: 0 };
    pendingDiffs.set(key, pending);
  }
  window.clearTimeout(pending.cancelTimer);
  pending.users += 1;
  return pending.promise;
}

function releasePackageDiff(key: string): void {
  const pending = pendingDiffs.get(key);
  if (!pending) return;
  pending.users -= 1;
  if (pending.users > 0) return;
  // Deferred: a StrictMode remount acquires it again before this runs.
  pending.cancelTimer = window.setTimeout(() => {
    if (pendingDiffs.get(key) !== pending || pending.users > 0) return;
    pendingDiffs.delete(key);
    window.electronAPI.cancelPackageDiff(pending.payload);
  }, 0);
}

function readProgressPayload(payload: unknown): ReleaseDiffProgressPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = payload as Partial<ReleaseDiffProgressPayload>;
  return typeof value.releaseDiff === 'string' ? { releaseDiff: value.releaseDiff, message: value.message || '' } : null;
}

/** Registry steps of the running comparison: one segment per step, filled as steps complete. */
function CompareProgress({ progress }: { progress: CompareProgressState | null }): JSX.Element {
  const steps = Math.max(progress?.steps ?? 0, 0);
  const step = Math.min(Math.max(progress?.step ?? 0, 0), steps);
  return (
    <div className="mx-auto mt-6 w-full max-w-md space-y-3 rounded-lg border border-border bg-card p-5 shadow-sm">
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-medium">{progress?.message || 'Contacting the registry...'}</p>
        {steps > 0 && (
          <span className="shrink-0 font-mono text-xs text-muted-foreground">
            Step {step}/{steps}
          </span>
        )}
      </div>
      {steps > 0 ? (
        <div className="flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={step}>
          {Array.from({ length: steps }).map((_, index) => (
            <div key={index} className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full bg-primary transition-[width] duration-300 ease-out ${index === step ? 'animate-pulse' : ''}`}
                style={{ width: index < step ? '100%' : index === step ? '35%' : '0%' }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/60" />
        </div>
      )}
      <p className="text-xs text-muted-foreground">The registry compares the two releases; this may take a while.</p>
    </div>
  );
}

/** Blurred sample comparison behind the Pro prompt: the registry compares releases only with a Pro plan. */
function ProPlanRequired({ message }: { message?: string }): JSX.Element {
  return (
    <div className="relative flex min-h-[320px] min-h-0 flex-1 flex-col overflow-hidden">
      <div aria-hidden="true" ref={element => element?.setAttribute('inert', '')} className="pointer-events-none flex min-h-0 flex-1 select-none flex-col blur-sm">
        <ReleaseDiffView report={RELEASE_DIFF_PREVIEW} preview />
      </div>
      <div className="absolute inset-0 overflow-auto bg-background/40 p-4">
        <div className="m-auto mt-10 max-w-sm space-y-3 rounded-lg border border-border bg-card p-6 text-center shadow-lg">
          <Lock size={22} className="mx-auto text-primary" />
          <h3 className="font-semibold">Compare versions with Pro</h3>
          <p className="text-sm text-muted-foreground">
            See exactly what changed between the installed release and the latest one: source code, table contents and
            objects added or removed. {message || 'Release comparison is available with an active Pro plan.'}
          </p>
          <a
            href={PLANS_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            See Pro plans
            <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </div>
  );
}

export interface ReleaseComparisonProps {
  packageName: string;
  registryName: string;
  /** Older release (version or dist-tag). */
  from: string;
  /** Newer release (version or dist-tag). */
  to: string;
  /** Called with each comparison result, e.g. to show the versions the dist-tags resolved to. */
  onResult?: (data: PackageDiffData) => void;
}

/**
 * Compares two releases of a package on the registry and shows the differences: progress while it runs,
 * the Pro prompt, an error, or the diff. Changing the releases (or unmounting) cancels a running comparison.
 * Fills its flex column: give it a `min-h-0 flex-1` slot.
 */
export function ReleaseComparison({ packageName, registryName, from, to, onResult }: ReleaseComparisonProps): JSX.Element {
  const { recordDetachedSession } = useLogger();
  const [data, setData] = useState<PackageDiffData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<CompareProgressState | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const diffKey = releaseDiffKey({ packageName, registryName, from, to });

  // Steps of this comparison, from the worker's progress bar (matched by its payload key).
  useEffect(() => {
    if (!loading) return undefined;
    return window.electronAPI.onLoggerEvent(event => {
      if (event.type !== 'progressbar' || !event.progress) return;
      const payload = readProgressPayload(event.progress.payload);
      if (payload?.releaseDiff !== diffKey) return;
      const { current, total } = event.progress;
      setProgress(prev => ({
        step: typeof current === 'number' ? current : prev?.step ?? 0,
        steps: typeof total === 'number' ? total : prev?.steps ?? 0,
        message: payload.message || prev?.message || '',
      }));
    });
  }, [diffKey, loading]);

  useEffect(() => {
    if (!packageName || !registryName || !from || !to) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setData(null);
    setError(null);
    setProgress(null);
    const payload: PackageDiffPayload = { packageName, registryName, from, to };
    acquirePackageDiff(diffKey, payload, result => {
      if (result.logSessionId || result.logFilePath) {
        recordDetachedSession('Compare Releases', {
          logSessionId: result.logSessionId,
          logFilePath: result.logFilePath,
        }, result.success ? 'completed' : result.cancelled ? 'cancelled' : 'error');
      }
    })
      .then(result => {
        if (cancelled) return;
        setData(result);
        onResultRef.current?.(result);
        if (!result.success && !result.proPlanRequired) {
          setError(result.error || 'Unable to compare the releases.');
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      releasePackageDiff(diffKey);
    };
  }, [diffKey, recordDetachedSession, packageName, registryName, from, to]);

  if (loading) return <CompareProgress progress={progress} />;
  if (data?.proPlanRequired) return <ProPlanRequired message={data.error} />;
  if (error) {
    return (
      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        {error}
      </div>
    );
  }
  if (data?.report) return <ReleaseDiffView report={data.report} />;
  return <></>;
}

export function ComparePage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useMemo(() => readState(location.state), [location.state]);
  const [resolved, setResolved] = useState<{ from?: string; to?: string } | null>(null);
  const ready = Boolean(state.packageName && state.registryName && state.from && state.to);

  if (!ready) {
    return (
      <>
        <div className="flex h-full items-center justify-center pb-20">
          <h2 className="text-xl font-semibold">Comparison unavailable</h2>
        </div>
        <FloatingActionFooter onBack={() => navigate('/')} />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{state.packageName}</h2>
        <span className="flex items-center gap-1.5 font-mono text-sm text-muted-foreground">
          {resolved?.from || state.from}
          <ArrowRight size={14} />
          {resolved?.to || state.to}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col pb-20">
        <ReleaseComparison
          packageName={state.packageName!}
          registryName={state.registryName!}
          from={state.from!}
          to={state.to!}
          onResult={result => setResolved({ from: result.from, to: result.to })}
        />
      </div>
      <FloatingActionFooter onBack={() => navigate(-1)} />
    </div>
  );
}
