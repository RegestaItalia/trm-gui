import { useMemo, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Clock, FolderTree, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { useConnection } from '../state/ConnectionContext';
import { getCachedDashboardData, subscribeToDashboardData } from '../state/dashboardDataCache';
import { PACKAGE_CONTENT_STATE_KEY } from './PackageContentPage';

const FORM_ID = 'package-content-form';

interface PackageContentForm {
  packageName: string;
  version: string;
}

const DEFAULT_FORM: PackageContentForm = { packageName: '', version: 'latest' };

/** Picks a package release, then opens the Package Content view on it. */
export function PackageContentFormPage(): JSX.Element {
  const navigate = useNavigate();
  const { isRegistryConnected, registryName } = useConnection();
  const dashboardData = useSyncExternalStore(subscribeToDashboardData, getCachedDashboardData, getCachedDashboardData);
  const [form, setForm] = useState<PackageContentForm>(DEFAULT_FORM);

  // Installed packages of the connected registry: typing one's name fills in its installed release.
  const installed = useMemo(
    () => (dashboardData?.packages || []).filter(p => p.registryName === registryName),
    [dashboardData?.packages, registryName],
  );

  const packageName = form.packageName.trim();
  const version = form.version.trim() || 'latest';
  const canView = isRegistryConnected && Boolean(registryName && packageName);
  const hasChangedValues = (Object.keys(DEFAULT_FORM) as Array<keyof PackageContentForm>)
    .some(key => form[key] !== DEFAULT_FORM[key]);

  const update = (patch: Partial<PackageContentForm>) => {
    setForm(current => ({ ...current, ...patch }));
  };

  const changePackage = (value: string) => {
    const match = installed.find(p => p.name === value.trim());
    const versionUntouched = !form.version.trim() || form.version === DEFAULT_FORM.version;
    update(match && versionUntouched ? { packageName: value, version: match.version } : { packageName: value });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canView) return;
    const state = { packageName, registryName, version };
    window.sessionStorage.setItem(PACKAGE_CONTENT_STATE_KEY, JSON.stringify(state));
    navigate('/package-content/view', { state });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-20">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <FolderTree size={18} />
        </span>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">Package content</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            View the contents of a package release{registryName ? ` on registry "${registryName}"` : ''}.
          </p>
        </div>
      </div>

      {!isRegistryConnected && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
          <AlertTriangle size={16} className="shrink-0" />
          Select a registry to view package contents.
        </div>
      )}

      <form id={FORM_ID} onSubmit={submit} className="glass-card space-y-4 rounded-md p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="content-package">
              Package <span className="text-destructive">*</span>
            </Label>
            <Input
              id="content-package"
              value={form.packageName}
              onChange={event => changePackage(event.target.value)}
              disabled={!isRegistryConnected}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">Package name.</p>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="content-version">Version</Label>
            <Input
              id="content-version"
              value={form.version}
              onChange={event => update({ version: event.target.value })}
              placeholder="latest"
              disabled={!isRegistryConnected}
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">Package version or distribution tag.</p>
          </div>
        </div>
      </form>

      <FloatingActionFooter>
        <div className="flex items-center gap-2">
          {hasChangedValues && (
            <Button type="button" variant="outline" onClick={() => update(DEFAULT_FORM)}>
              <RotateCcw size={16} />
              Restore defaults
            </Button>
          )}
          <Button type="submit" form={FORM_ID} disabled={!canView}>
            <Clock size={16} />
            Execute
          </Button>
        </div>
      </FloatingActionFooter>
    </div>
  );
}
