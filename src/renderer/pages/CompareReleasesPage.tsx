import { useMemo, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock, GitCompare, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { useConnection } from '../state/ConnectionContext';
import { getCachedDashboardData, subscribeToDashboardData } from '../state/dashboardDataCache';
import { COMPARE_STATE_KEY } from './ComparePage';

const FORM_ID = 'compare-releases-form';

interface CompareForm {
  packageName: string;
  from: string;
  to: string;
}

const DEFAULT_FORM: CompareForm = { packageName: '', from: '', to: 'latest' };

/** Picks a package and two of its releases, then opens the Compare page on them. */
export function CompareReleasesPage(): JSX.Element {
  const navigate = useNavigate();
  const { isRegistryConnected, registryName } = useConnection();
  const dashboardData = useSyncExternalStore(subscribeToDashboardData, getCachedDashboardData, getCachedDashboardData);
  const [form, setForm] = useState<CompareForm>(DEFAULT_FORM);

  // Installed packages of the connected registry: typing one's name fills in its installed release as "From".
  const installed = useMemo(
    () => (dashboardData?.packages || []).filter(p => p.registryName === registryName),
    [dashboardData?.packages, registryName],
  );

  const packageName = form.packageName.trim();
  const from = form.from.trim();
  const to = form.to.trim() || 'latest';
  const sameRelease = Boolean(from) && from === to;
  const canCompare = isRegistryConnected && Boolean(registryName && packageName && from) && !sameRelease;
  const hasChangedValues = (Object.keys(DEFAULT_FORM) as Array<keyof CompareForm>)
    .some(key => form[key] !== DEFAULT_FORM[key]);

  const update = (patch: Partial<CompareForm>) => {
    setForm(current => ({ ...current, ...patch }));
  };

  const changePackage = (value: string) => {
    const match = installed.find(p => p.name === value.trim());
    update(match && !form.from.trim() ? { packageName: value, from: match.version } : { packageName: value });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canCompare) return;
    const state = { packageName, registryName, from, to };
    window.sessionStorage.setItem(COMPARE_STATE_KEY, JSON.stringify(state));
    navigate('/compare', { state });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-20">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <GitCompare size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">Compare releases</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Show what changed between two releases of a package{registryName ? ` on registry "${registryName}"` : ''}.
          </p>
        </div>
      </div>

      {!isRegistryConnected && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle size={16} className="shrink-0" />
          Select a registry to compare releases.
        </div>
      )}

      <form id={FORM_ID} onSubmit={submit} className="glass-card space-y-4 rounded-md p-4">
        <div className="space-y-1.5">
          <Label htmlFor="compare-package">
            Package <span className="text-destructive">*</span>
          </Label>
          <Input
            id="compare-package"
            value={form.packageName}
            onChange={event => changePackage(event.target.value)}
            disabled={!isRegistryConnected}
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">Package name.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="compare-from">
              From <span className="text-destructive">*</span>
            </Label>
            <Input
              id="compare-from"
              value={form.from}
              onChange={event => update({ from: event.target.value })}
              disabled={!isRegistryConnected}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">Older release version or distribution tag.</p>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="compare-to">To</Label>
            <Input
              id="compare-to"
              value={form.to}
              onChange={event => update({ to: event.target.value })}
              placeholder="latest"
              disabled={!isRegistryConnected}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">Newer release version or distribution tag.</p>
          </div>
        </div>
        {sameRelease && <p className="text-xs text-destructive">Choose two different releases.</p>}
      </form>

      <FloatingActionFooter>
        <div className="flex items-center gap-2">
          {hasChangedValues && (
            <Button type="button" variant="outline" onClick={() => update(DEFAULT_FORM)}>
              <RotateCcw size={16} />
              Restore defaults
            </Button>
          )}
          <Button type="submit" form={FORM_ID} disabled={!canCompare}>
            <Clock size={16} />
            Execute
          </Button>
        </div>
      </FloatingActionFooter>
    </div>
  );
}
