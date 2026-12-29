import { useEffect, useState } from 'react';
import { FolderOpen, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ValueHelp } from '../components/ValueHelp';
import type { SettingsData } from '../../shared/ipc-types';

const REGISTRY_AUTOCONNECT_KEY = 'guiRegistryAutoConnect';
const REGISTRY_AUTOCONNECT_ALIAS_KEY = 'guiRegistryAutoConnectAlias';
const SYSTEM_AUTOCONNECT_KEY = 'guiSystemAutoConnect';
const SYSTEM_AUTOCONNECT_ALIAS_KEY = 'guiSystemAutoConnectAlias';
const NPM_GLOBAL_PATH_KEY = 'npmGlobalPath';
const SYSTEM_UPDATE_CHECK_KEY = 'guiSystemUpdateCheck';
const TELEMETRY_KEY = 'telemetry';
const FULL_LOG_ON_SYSTEM_KEY = 'fullLogOnSystem';

export function SettingsPage(): JSX.Element {
  const [settings, setSettings] = useState<SettingsData>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [npmGlobalPath, setNpmGlobalPath] = useState('');

  useEffect(() => {
    let cancelled = false;

    void window.electronAPI.getSettings()
      .then(loadedSettings => {
        if (!cancelled) {
          setSettings(loadedSettings);
          setNpmGlobalPath(loadedSettings.npmGlobalPath || '');
        }
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const saveSetting = async (key: string, value: string | boolean, message: string) => {
    setIsSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      await window.electronAPI.setSetting(key, String(value));
      setSettings(prev => ({ ...prev, [key]: value }));
      setSavedMessage(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePickLandscape = async () => {
    setError(null);
    setSavedMessage(null);
    const result = await window.electronAPI.pickFile();
    if (result.canceled || !result.filePath) return;
    await saveSetting('sapLandscape', result.filePath, 'SAP Landscape saved.');
  };

  const handlePickNpmGlobalPath = async () => {
    setError(null);
    setSavedMessage(null);
    const result = await window.electronAPI.pickFile({ pickerType: 'output' });
    if (!result.canceled && result.filePath) setNpmGlobalPath(result.filePath);
  };

  const handleSaveNpmGlobalPath = async () => {
    const value = npmGlobalPath.trim();
    await saveSetting(
      NPM_GLOBAL_PATH_KEY,
      value,
      'npm global modules path saved. Restart TRM GUI to reload plugins from this location.',
    );
    setNpmGlobalPath(value);
  };

  const handleGuiRegistryAutoConnect = async (checked: boolean) => {
    await saveSetting(REGISTRY_AUTOCONNECT_KEY, checked, 'Registry auto-connect setting saved.');
  };

  const handleGuiSystemAutoConnect = async (checked: boolean) => {
    await saveSetting(SYSTEM_AUTOCONNECT_KEY, checked, 'System auto-connect setting saved.');
  };

  const handleGuiRegistryAutoConnectAlias = async (alias: string) => {
    await saveSetting(REGISTRY_AUTOCONNECT_ALIAS_KEY, alias, 'Registry auto-connect alias saved.');
  };

  const handleGuiSystemAutoConnectAlias = async (alias: string) => {
    await saveSetting(SYSTEM_AUTOCONNECT_ALIAS_KEY, alias, 'System auto-connect alias saved.');
  };

  const handleSystemUpdateCheck = async (checked: boolean) => {
    await saveSetting(SYSTEM_UPDATE_CHECK_KEY, checked, 'System package update check setting saved.');
  };

  const handleTelemetry = async (checked: boolean) => {
    await saveSetting(TELEMETRY_KEY, checked, checked ? 'Anonymous telemetry enabled.' : 'Anonymous telemetry disabled.');
  };

  const handleFullLogOnSystem = async (checked: boolean) => {
    await saveSetting(
      FULL_LOG_ON_SYSTEM_KEY,
      checked,
      checked ? 'The full log of actions will be saved on the system.' : 'The full log of actions will not be saved on the system.',
    );
  };

  const guiRegistryAutoConnect = settings.guiRegistryAutoConnect === true;
  const guiSystemAutoConnect = settings.guiSystemAutoConnect === true;
  const guiRegistryAutoConnectAlias = settings.guiRegistryAutoConnectAlias || '';
  const guiSystemAutoConnectAlias = settings.guiSystemAutoConnectAlias || '';
  const guiSystemUpdateCheck = settings.guiSystemUpdateCheck !== false;
  const telemetry = settings.telemetry === true;
  const fullLogOnSystem = settings.fullLogOnSystem !== false;

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-5 pb-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Settings</h2>
        <p className="mt-1 text-sm text-muted-foreground">Application preferences stored in TRM global settings.</p>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {savedMessage && (
        <div className="rounded-md border border-emerald-300/60 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300">
          {savedMessage}
        </div>
      )}

      <div className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">npm</h3>
        </div>
        <div className="space-y-3 p-4">
          <Label htmlFor="npm-global-path">Global modules path</Label>
          <div className="flex gap-2">
            <Input
              id="npm-global-path"
              value={npmGlobalPath}
              onChange={event => setNpmGlobalPath(event.target.value)}
              placeholder={isLoading ? 'Loading...' : 'Enter the path returned by npm root -g'}
              disabled={isLoading || isSaving}
              className="flex-1 font-mono text-xs"
            />
            <Button variant="outline" onClick={handlePickNpmGlobalPath} disabled={isLoading || isSaving} className="gap-2">
              <FolderOpen size={16} />
              Browse
            </Button>
            <Button
              onClick={() => void handleSaveNpmGlobalPath()}
              disabled={isLoading || isSaving || npmGlobalPath.trim() === (settings.npmGlobalPath || '')}
            >
              Save
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Used to discover globally installed TRM plugins and dependencies. Clear the value to restore automatic detection,
            then restart TRM GUI.
          </p>
        </div>
      </div>

      <div className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">SAP Landscape</h3>
        </div>
        <div className="space-y-3 p-4">
          <Label htmlFor="sap-landscape">Landscape file</Label>
          <div className="flex gap-2">
            <Input
              id="sap-landscape"
              value={settings.sapLandscape || ''}
              readOnly
              placeholder={isLoading ? 'Loading...' : 'No file selected'}
              className="flex-1"
            />
            <Button variant="outline" onClick={handlePickLandscape} disabled={isLoading || isSaving} className="gap-2">
              <FolderOpen size={16} />
              Browse
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">Registry</h3>
        </div>
        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="registry-auto-connect">Connect to registry if default available</Label>
              <p className="mt-1 text-xs text-muted-foreground">Automatically connects when exactly one registry is available.</p>
            </div>
            <input
              id="registry-auto-connect"
              type="checkbox"
              checked={guiRegistryAutoConnect}
              disabled={isLoading || isSaving}
              onChange={event => void handleGuiRegistryAutoConnect(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="registry-auto-connect-alias">Registry auto-connect alias</Label>
            <ValueHelp
              id="registry-auto-connect-alias"
              value={guiRegistryAutoConnectAlias}
              onChange={value => void handleGuiRegistryAutoConnectAlias(value)}
              type="registry-aliases"
              disabled={isLoading || isSaving}
              placeholder="Select a registry alias"
            />
            <p className="text-xs text-muted-foreground">Used when registry auto-connect is enabled.</p>
          </div>
        </div>
      </div>

      <div className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">System</h3>
        </div>
        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="system-auto-connect">Connect to system if default available</Label>
              <p className="mt-1 text-xs text-muted-foreground">Automatically connects when a matching system alias is available.</p>
            </div>
            <input
              id="system-auto-connect"
              type="checkbox"
              checked={guiSystemAutoConnect}
              disabled={isLoading || isSaving}
              onChange={event => void handleGuiSystemAutoConnect(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="system-auto-connect-alias">System auto-connect alias</Label>
            <ValueHelp
              id="system-auto-connect-alias"
              value={guiSystemAutoConnectAlias}
              onChange={value => void handleGuiSystemAutoConnectAlias(value)}
              type="system-aliases"
              disabled={isLoading || isSaving}
              placeholder="Select a system alias"
            />
            <p className="text-xs text-muted-foreground">Used when system auto-connect is enabled.</p>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div>
              <Label htmlFor="system-update-check">Check for TRM system package updates</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Checks compatible trm-server and trm-rest releases and proposes available upgrades.
              </p>
            </div>
            <input
              id="system-update-check"
              type="checkbox"
              checked={guiSystemUpdateCheck}
              disabled={isLoading || isSaving}
              onChange={event => void handleSystemUpdateCheck(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div className="min-w-0">
              <Label htmlFor="full-log-on-system">Save the full log of actions on the system</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                After an install, uninstall or publish, saves everything the action logged in the SAP application log,
                opened from transaction /ATRM/LOG (kept 7 days by default). The action log itself is always written.
              </p>
            </div>
            <input
              id="full-log-on-system"
              type="checkbox"
              checked={fullLogOnSystem}
              disabled={isLoading || isSaving}
              onChange={event => void handleFullLogOnSystem(event.target.checked)}
              className="h-4 w-4 shrink-0 accent-primary"
            />
          </div>
        </div>
      </div>

      <div className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">Privacy</h3>
        </div>
        <div className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <Label htmlFor="telemetry">Send anonymous install telemetry</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                After an install, send the registry the outcome, durations, import return codes, object counts per type and
                SAP release levels (SAP_BASIS, product, database, kernel). It helps estimate import times and spot
                incompatible releases. System IDs, hosts, users and package contents are never sent.
              </p>
            </div>
            <input
              id="telemetry"
              type="checkbox"
              checked={telemetry}
              disabled={isLoading || isSaving}
              onChange={event => void handleTelemetry(event.target.checked)}
              className="h-4 w-4 shrink-0 accent-primary"
            />
          </div>
        </div>
      </div>

      {(isLoading || isSaving) && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" />
          {isLoading ? 'Loading settings...' : 'Saving settings...'}
        </div>
      )}
    </div>
  );
}
