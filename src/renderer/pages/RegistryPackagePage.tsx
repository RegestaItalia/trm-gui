import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Calendar, Check, Download, GitBranch, Globe, Info, Lock, PackagePlus, PackageX, RefreshCw, RotateCcw, Scale, Server, Tag } from 'lucide-react';
import { compare as compareSemver, valid as validSemver } from 'semver';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { PackageContentView } from '../components/PackageContentView';
import { recordResult, toErrorResult, useLazyRegistryRead, type Loaded } from '../hooks/useLazyRegistryRead';
import { InlineNotice, ResultNotice } from '../components/RegistryNotices';
import { ReadmeRenderer } from '../components/ReadmeRenderer';
import { getComparedVersionClass } from '../lib/versionIndicators';
import {
  ensureDashboardDataCacheKey,
  getCachedDashboardData,
  getDashboardCacheKey,
  requestDashboardData,
  subscribeToDashboardData,
} from '../state/dashboardDataCache';
import { ManifestView } from './ManifestPage';
import { ReleaseComparison } from './ComparePage';
import { useConnection } from '../state/ConnectionContext';
import { useLogger } from '../state/LoggerContext';
import {
  RegistryConnectPrompt,
  RegistryStateMessage,
  formatMaintainers,
  formatRegistryDate,
  registryPackagePath,
} from './RegistryPage';
import type {
  RegistryContentData,
  RegistryManifestData,
  RegistryNamespaceData,
  RegistryNavigationResult,
  RegistryPackageInfoData,
  RegistryLicenseData,
  RegistryReadmeData,
} from '../../shared/ipc-types';

type PackageTab = 'readme' | 'license' | 'versions' | 'dependencies' | 'manifest' | 'contents' | 'compare';

/** Package names never contain `%`: decoding only undoes the route encoding. */
function decodePackageName(value: string | undefined): string {
  const raw = (value ?? '').replace(/^\/+|\/+$/g, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function PackageSkeleton(): JSX.Element {
  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-md border border-border bg-card p-5">
        <Skeleton className="h-7 w-2/5" />
        <Skeleton className="h-4 w-3/5" />
        <div className="flex flex-wrap gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <Skeleton className="h-8 w-80" />
      <div className="space-y-3 rounded-md border border-border bg-card p-5">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
      </div>
    </div>
  );
}

function TabSkeleton(): JSX.Element {
  return (
    <div className="space-y-3 p-5">
      <Skeleton className="h-6 w-1/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  );
}

function MetaItem({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground" title={label}>
      <span className="shrink-0">{icon}</span>
      <span className="sr-only">{label}: </span>
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}

/** Website/git URLs are shown as selectable text: the app has no safe external-link handler. */
function UrlText({ value }: { value: string }): JSX.Element {
  return <span className="select-text break-all" title={value}>{value}</span>;
}

function getVersionDate(info: RegistryPackageInfoData, version: string): number {
  const time = Date.parse(info.versionDates[version] ?? '');
  return Number.isNaN(time) ? 0 : time;
}

type InstallRelation = 'notInstalled' | 'same' | 'older' | 'newer' | 'different';

/** How the release installed on the system relates to the release being viewed. */
function getInstallRelation(installedVersion: string | undefined, releaseVersion: string): InstallRelation {
  if (!installedVersion) return 'notInstalled';
  if (installedVersion === releaseVersion) return 'same';
  const installed = validSemver(installedVersion);
  const release = validSemver(releaseVersion);
  if (!installed || !release) return 'different';
  const comparison = compareSemver(installed, release);
  if (comparison === 0) return 'same';
  return comparison < 0 ? 'older' : 'newer';
}

/**
 * Whether the viewed release is installed on the connected system, with the action that fits: Overwrite when
 * this very release is installed, Install otherwise. Colours follow the dashboard version indicators.
 */
function ReleaseInstallStatus({ systemName, status, installedVersion, releaseVersion, onInstall }: {
  systemName: string;
  status: 'loading' | 'unavailable' | 'ready';
  installedVersion?: string;
  releaseVersion: string;
  onInstall: (overwrite: boolean) => void;
}): JSX.Element {
  const relation = getInstallRelation(installedVersion, releaseVersion);
  const system = <span className="font-medium text-foreground">{systemName}</span>;
  const installed = installedVersion ? (
    <span className={`font-mono text-xs font-medium ${getComparedVersionClass(releaseVersion, installedVersion)}`}>{installedVersion}</span>
  ) : null;

  let icon: ReactNode;
  let text: ReactNode;
  if (status === 'loading') {
    icon = <Server size={14} className="text-muted-foreground" />;
    text = <Skeleton className="h-4 w-56 max-w-full" />;
  } else if (status === 'unavailable') {
    icon = <AlertTriangle size={14} className="text-orange-500" />;
    text = <>Couldn&apos;t read the packages installed on {system}.</>;
  } else if (relation === 'same') {
    icon = <Check size={14} className="text-emerald-600 dark:text-emerald-400" />;
    text = <>This release is installed on {system}.</>;
  } else if (relation === 'older') {
    icon = <ArrowUp size={14} className="text-blue-600" />;
    text = <>Installed on {system}: {installed}, older than this release.</>;
  } else if (relation === 'newer') {
    icon = <ArrowDown size={14} className="text-muted-foreground" />;
    text = <>Installed on {system}: {installed}, newer than this release.</>;
  } else if (relation === 'different') {
    icon = <Info size={14} className="text-muted-foreground" />;
    text = <>Installed on {system}: {installed}.</>;
  } else {
    icon = <Server size={14} className="text-muted-foreground" />;
    text = <>Not installed on {system}.</>;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted-foreground">
        <span className="shrink-0">{icon}</span>
        <span className="min-w-0 break-words">{text}</span>
      </div>
      {relation === 'same' && status === 'ready' ? (
        <Button type="button" size="sm" variant="outline" onClick={() => onInstall(true)}>
          <RotateCcw size={14} />
          Overwrite
        </Button>
      ) : (
        <Button type="button" size="sm" disabled={status === 'loading'} onClick={() => onInstall(false)}>
          <PackagePlus size={14} />
          Install
        </Button>
      )}
    </div>
  );
}

/** Picks a release of the package for the comparison. */
function ReleaseSelect({ id, label, value, versions, tagsByVersion, yanked, onChange }: {
  id: string;
  label: string;
  value?: string;
  versions: string[];
  tagsByVersion: Map<string, string[]>;
  yanked: Set<string>;
  onChange: (version: string) => void;
}): JSX.Element {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</label>
      <Select value={value ?? ''} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-52 max-w-full">
          <SelectValue placeholder="Select a release" />
        </SelectTrigger>
        <SelectContent className="max-h-[calc(100vh-4rem)]">
          {versions.map(version => {
            const tags = tagsByVersion.get(version) ?? [];
            return (
              <SelectItem key={version} value={version}>
                {version}{tags.length > 0 ? ` (${tags.join(', ')})` : ''}{yanked.has(version) ? ' (yanked)' : ''}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
}

export function RegistryPackagePage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { recordDetachedSession } = useLogger();
  const { isRegistryConnected, registryName, registryUser, isSystemConnected, systemName, systemType } = useConnection();
  const dashboardData = useSyncExternalStore(subscribeToDashboardData, getCachedDashboardData, getCachedDashboardData);
  const [dashboardFailed, setDashboardFailed] = useState(false);

  const packageName = decodePackageName(params['*']);
  const requestedVersion = searchParams.get('version')?.trim() || '';
  const [activeTab, setActiveTab] = useState<PackageTab>('readme');
  const [info, setInfo] = useState<Loaded<RegistryPackageInfoData> | null>(null);
  const [infoReload, setInfoReload] = useState(0);
  const infoRequestRef = useRef(0);

  const infoKey = `${registryName ?? ''}\u0000${registryUser ?? ''}\u0000${packageName}\u0000${requestedVersion}\u0000${infoReload}`;

  useEffect(() => {
    const requestId = ++infoRequestRef.current;
    if (!isRegistryConnected || !packageName) {
      setInfo(null);
      return;
    }
    setInfo({ key: infoKey });
    void window.electronAPI.registryPackageInfo({ name: packageName, version: requestedVersion || undefined })
      .catch((err: unknown) => toErrorResult<RegistryPackageInfoData>(err))
      .then(result => {
        recordResult(recordDetachedSession, 'Load Registry Package', result);
        if (requestId !== infoRequestRef.current) return;
        setInfo({ key: infoKey, result });
      });
  }, [infoKey, isRegistryConnected, packageName, recordDetachedSession, requestedVersion]);

  const infoData = info?.result?.status === 'ok' ? info.result.data : undefined;
  // tab data is read for the release the info resolved (a dist-tag such as `latest` becomes its version)
  const releaseKey = infoData ? `${infoKey}\u0000${infoData.version}` : null;
  const releaseVersion = infoData?.version;

  // a release without license files has no License tab: README is shown until one that has them is selected
  const visibleTab: PackageTab = activeTab === 'license' && infoData && !infoData.hasLicenseFiles ? 'readme' : activeTab;

  const [readme, reloadReadme] = useLazyRegistryRead<RegistryReadmeData>(
    visibleTab === 'readme',
    releaseKey,
    () => window.electronAPI.registryReadme({ name: packageName, version: releaseVersion }),
    'Load Registry Package README',
    recordDetachedSession,
  );
  const [license, reloadLicense] = useLazyRegistryRead<RegistryLicenseData>(
    visibleTab === 'license',
    releaseKey,
    () => window.electronAPI.registryLicense({ name: packageName, version: releaseVersion }),
    'Load Registry Package License',
    recordDetachedSession,
  );
  const [manifest, reloadManifest] = useLazyRegistryRead<RegistryManifestData>(
    activeTab === 'manifest',
    releaseKey,
    () => window.electronAPI.registryManifest({ name: packageName, version: releaseVersion }),
    'Load Registry Package Manifest',
    recordDetachedSession,
  );
  const manifestData = manifest?.result?.status === 'ok' ? manifest.result.data.manifest : undefined;
  // the manifest view shows the namespace it carries; the registry one is read only when it doesn't
  const [namespace, reloadNamespace] = useLazyRegistryRead<RegistryNamespaceData>(
    activeTab === 'manifest' && Boolean(infoData?.hasNamespace) && Boolean(manifestData) && !('namespace' in (manifestData ?? {})),
    releaseKey,
    () => window.electronAPI.registryNamespace({ name: packageName, version: releaseVersion }),
    'Load Registry Package Namespace',
    recordDetachedSession,
  );

  const [content, reloadContent] = useLazyRegistryRead<RegistryContentData>(
    activeTab === 'contents',
    releaseKey,
    () => window.electronAPI.registryContent({ name: packageName, version: releaseVersion }),
    'Load Registry Package Content',
    recordDetachedSession,
  );

  // Packages installed on the connected system, shared with the dashboard (read once, then cached).
  useEffect(() => {
    setDashboardFailed(false);
    if (!isSystemConnected) return undefined;
    ensureDashboardDataCacheKey(getDashboardCacheKey(systemName, systemType));
    if (getCachedDashboardData()) return undefined;
    let cancelled = false;
    requestDashboardData()
      .then(result => {
        if (result.logSessionId || result.logFilePath) {
          recordDetachedSession('Load Dashboard', {
            logSessionId: result.logSessionId,
            logFilePath: result.logFilePath,
          }, result.connected ? 'completed' : 'error');
        }
      })
      .catch(() => {
        if (!cancelled) setDashboardFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isSystemConnected, recordDetachedSession, systemName, systemType]);

  const installedPackage = useMemo(() => {
    if (!infoData) return undefined;
    return dashboardData?.packages?.find(p => p.name === infoData.name && p.registryName === registryName);
  }, [dashboardData?.packages, infoData, registryName]);
  const installStatus: 'loading' | 'unavailable' | 'ready' = dashboardFailed || (dashboardData && !dashboardData.connected)
    ? 'unavailable'
    : dashboardData ? 'ready' : 'loading';

  const tagsByVersion = useMemo(() => {
    const tags = new Map<string, string[]>();
    Object.entries(infoData?.distTags ?? {}).forEach(([tag, version]) => {
      tags.set(version, [...(tags.get(version) ?? []), tag]);
    });
    return tags;
  }, [infoData?.distTags]);

  const sortedVersions = useMemo(() => {
    if (!infoData) return [];
    return infoData.versions
      .map((version, index) => ({ version, index, time: getVersionDate(infoData, version) }))
      .sort((a, b) => (b.time - a.time) || (b.index - a.index))
      .map(item => item.version);
  }, [infoData]);

  // Releases compared in the Compare tab: the installed one (or the previous one) against the viewed one,
  // until the user picks others for this release.
  const compareKey = `${registryName ?? ''}\u0000${packageName}\u0000${infoData?.version ?? ''}`;
  const [compareSelection, setCompareSelection] = useState<{ key: string; from?: string; to?: string }>({ key: '' });
  const selection = compareSelection.key === compareKey ? compareSelection : { key: compareKey };
  const defaultCompareFrom = useMemo(() => {
    if (!infoData) return undefined;
    const installedVersion = installedPackage?.version;
    if (installedVersion && installedVersion !== infoData.version && sortedVersions.includes(installedVersion)) return installedVersion;
    const index = sortedVersions.indexOf(infoData.version);
    return (index >= 0 ? sortedVersions[index + 1] : undefined) ?? sortedVersions.find(version => version !== infoData.version);
  }, [infoData, installedPackage?.version, sortedVersions]);
  const compareFrom = selection.from ?? defaultCompareFrom;
  const compareTo = selection.to ?? infoData?.version;
  const selectCompareRelease = (side: 'from' | 'to', version: string): void => {
    setCompareSelection({ key: compareKey, from: compareFrom, to: compareTo, [side]: version });
  };

  const selectVersion = useCallback((version: string) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      if (version && version !== 'latest') next.set('version', version);
      else next.delete('version');
      return next;
    });
  }, [setSearchParams]);

  const openInstallCommand = (data: RegistryPackageInfoData, overwrite: boolean): void => {
    navigate('/commands/install', {
      state: {
        showBackButton: true,
        prefill: {
          package: data.name,
          version: data.version,
          ...(overwrite ? { overwrite: true } : {}),
        },
      },
    });
  };

  const goBack = (): void => {
    if (location.key === 'default') navigate('/registry');
    else navigate(-1);
  };

  const yanked = useMemo(() => new Set(infoData?.yankedVersions ?? []), [infoData?.yankedVersions]);
  const distTagEntries = Object.entries(infoData?.distTags ?? {});
  const selectValue = requestedVersion || 'latest';
  const selectHasValue = distTagEntries.some(([tag]) => tag === selectValue) || sortedVersions.includes(selectValue);

  const renderReadme = (): JSX.Element => {
    if (!readme?.result) return <TabSkeleton />;
    if (readme.result.status !== 'ok') {
      return <div className="p-5"><ResultNotice result={readme.result} onRetry={reloadReadme} /></div>;
    }
    return (
      <div className="p-5">
        <ReadmeRenderer content={readme.result.data.readme ?? ''} untrusted emptyText="No README available." />
      </div>
    );
  };

  const renderLicense = (data: RegistryPackageInfoData): JSX.Element => {
    if (!license?.result) return <TabSkeleton />;
    if (license.result.status !== 'ok') {
      return <div className="p-5"><ResultNotice result={license.result} onRetry={reloadLicense} /></div>;
    }
    const sections = [
      { title: data.license ? `License (${data.license})` : 'License', text: license.result.data.licenseText },
      { title: 'Notice', text: license.result.data.noticeText },
    ].filter(section => section.text);
    // legal text, shown exactly as shipped: never rendered as Markdown
    return (
      <div className="space-y-6 p-5">
        {sections.length === 0 ? <p className="text-sm text-muted-foreground">No license text available.</p> : null}
        {sections.map(section => (
          <section key={section.title} className="min-w-0 space-y-3">
            <h2 className="text-sm font-semibold">{section.title}</h2>
            <pre className="select-text whitespace-pre-wrap break-words font-mono text-xs leading-5 text-muted-foreground">{section.text}</pre>
          </section>
        ))}
      </div>
    );
  };

  const renderVersions = (data: RegistryPackageInfoData): JSX.Element => (
    <table className="w-full min-w-[480px] border-collapse text-sm">
      <thead className="sticky top-0 z-[1] bg-card">
        <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <th className="px-3 py-2.5 text-left">Version</th>
          <th className="px-3 py-2.5 text-left">Tags</th>
          <th className="px-3 py-2.5 text-left">Published</th>
        </tr>
      </thead>
      <tbody>
        {sortedVersions.map(version => {
          const current = version === data.version;
          return (
            <tr
              key={version}
              className={`cursor-pointer border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/35 ${current ? 'bg-primary/5' : ''}`}
              onClick={() => selectVersion(version)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  selectVersion(version);
                }
              }}
              role="button"
              tabIndex={0}
              aria-current={current ? 'true' : undefined}
            >
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`font-mono text-xs ${yanked.has(version) ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{version}</span>
                  {yanked.has(version) ? <Badge variant="destructive">Yanked</Badge> : null}
                  {current ? <Badge variant="secondary">Viewing</Badge> : null}
                </div>
              </td>
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap gap-1">
                  {(tagsByVersion.get(version) ?? []).map(tag => (
                    <Badge key={tag} variant="outline">{tag}</Badge>
                  ))}
                </div>
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">{formatRegistryDate(data.versionDates[version])}</td>
            </tr>
          );
        })}
        {sortedVersions.length === 0 ? (
          <tr>
            <td colSpan={3} className="px-4 py-8 text-center text-sm text-muted-foreground">No versions published</td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );

  const renderDependencies = (data: RegistryPackageInfoData): JSX.Element => (
    <table className="w-full min-w-[420px] border-collapse text-sm">
      <thead className="sticky top-0 z-[1] bg-card">
        <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          <th className="px-3 py-2.5 text-left">Package</th>
          <th className="px-3 py-2.5 text-left">Range</th>
        </tr>
      </thead>
      <tbody>
        {data.dependencies.map(dependency => (
          <tr key={`${dependency.name}@${dependency.version}`} className="border-b border-border/60 last:border-b-0">
            <td className="px-3 py-2.5">
              <Link to={registryPackagePath(dependency.name)} className="font-medium text-primary underline-offset-2 hover:underline">
                {dependency.name}
              </Link>
            </td>
            <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">{dependency.version}</td>
          </tr>
        ))}
        {data.dependencies.length === 0 ? (
          <tr>
            <td colSpan={2} className="px-4 py-8 text-center text-sm text-muted-foreground">This release has no dependencies</td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );

  const renderManifest = (data: RegistryPackageInfoData): JSX.Element => {
    if (!manifest?.result) return <TabSkeleton />;
    if (manifest.result.status !== 'ok') {
      return <div className="p-5"><ResultNotice result={manifest.result} onRetry={reloadManifest} /></div>;
    }
    const showRegistryNamespace = data.hasNamespace && !('namespace' in manifest.result.data.manifest);
    return (
      <div className="space-y-5 p-5">
        {showRegistryNamespace ? (
          <section>
            <h3 className="mb-2 text-sm font-semibold">Namespace</h3>
            {!namespace?.result ? (
              <Skeleton className="h-16 w-full" />
            ) : namespace.result.status !== 'ok' ? (
              <ResultNotice result={namespace.result} onRetry={reloadNamespace} />
            ) : (
              <div className="space-y-2">
                <div className="font-mono text-sm font-medium text-foreground">{namespace.result.data.namespace}</div>
                {namespace.result.data.descriptions.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full min-w-[420px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                          <th className="px-3 py-2 text-left">Language</th>
                          <th className="px-3 py-2 text-left">Description</th>
                          <th className="px-3 py-2 text-left">Owner</th>
                        </tr>
                      </thead>
                      <tbody>
                        {namespace.result.data.descriptions.map((description, index) => (
                          <tr key={`${description.language}-${index}`} className="border-b border-border/60 last:border-b-0">
                            <td className="px-3 py-2 text-muted-foreground">{description.language}</td>
                            <td className="px-3 py-2">{description.description}</td>
                            <td className="px-3 py-2 text-muted-foreground">{description.owner || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        ) : null}
        <div>
          <ManifestView manifest={manifest.result.data.manifest} />
        </div>
      </div>
    );
  };

  const renderContents = (): JSX.Element => (
    <PackageContentView result={content?.result} resultKey={content?.key ?? ''} onRetry={reloadContent} />
  );

  const renderCompare = (): JSX.Element => {
    if (sortedVersions.length < 2) {
      return <InlineNotice>This package has a single release: there is nothing to compare it with.</InlineNotice>;
    }
    return (
      <>
        <div className="flex shrink-0 flex-wrap items-end gap-3 rounded-md border border-border bg-card p-3">
          <ReleaseSelect
            id="registry-compare-from"
            label="From"
            value={compareFrom}
            versions={sortedVersions}
            tagsByVersion={tagsByVersion}
            yanked={yanked}
            onChange={version => selectCompareRelease('from', version)}
          />
          <ArrowRight size={16} className="mb-2.5 shrink-0 text-muted-foreground" />
          <ReleaseSelect
            id="registry-compare-to"
            label="To"
            value={compareTo}
            versions={sortedVersions}
            tagsByVersion={tagsByVersion}
            yanked={yanked}
            onChange={version => selectCompareRelease('to', version)}
          />
          {installedPackage && systemName ? (
            <p className="mb-2 min-w-0 text-xs text-muted-foreground">
              Installed on {systemName}: <span className="font-mono">{installedPackage.version}</span>
            </p>
          ) : null}
        </div>
        {!registryName || !compareFrom || !compareTo ? (
          <InlineNotice>Select two releases to compare.</InlineNotice>
        ) : compareFrom === compareTo ? (
          <InlineNotice>Choose two different releases.</InlineNotice>
        ) : (
          <div className="flex min-h-[320px] flex-1 flex-col">
            <ReleaseComparison packageName={packageName} registryName={registryName} from={compareFrom} to={compareTo} />
          </div>
        )}
      </>
    );
  };

  const renderContent = (): JSX.Element => {
    if (!isRegistryConnected) return <RegistryConnectPrompt />;
    if (!packageName) {
      return <RegistryStateMessage icon={<PackageX size={26} />} title="Package unavailable" />;
    }
    if (!info?.result) {
      return <div className="min-h-0 flex-1 overflow-auto"><PackageSkeleton /></div>;
    }
    if (info.result.status === 'notFound') {
      return (
        <RegistryStateMessage icon={<PackageX size={26} />} title="Package not found">
          {requestedVersion
            ? `"${packageName}" version "${requestedVersion}" was not found in this registry, or you can't read it.`
            : `"${packageName}" was not found in this registry, or you can't read it.`}
        </RegistryStateMessage>
      );
    }
    if (info.result.status === 'unsupported') {
      return (
        <RegistryStateMessage icon={<Info size={26} />} title="This registry doesn't support browsing">
          {registryName ? `"${registryName}" doesn't provide package details.` : 'The registry doesn\'t provide package details.'}
        </RegistryStateMessage>
      );
    }
    if (info.result.status === 'error') {
      return (
        <RegistryStateMessage icon={<AlertTriangle size={26} />} title="Unable to load the package" tone="error">
          <p className="break-words">{info.result.message}</p>
          <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => setInfoReload(value => value + 1)}>
            <RefreshCw size={14} />
            Retry
          </Button>
        </RegistryStateMessage>
      );
    }

    const data = info.result.data;
    return (
      <>
        <header className="shrink-0 space-y-3 rounded-md border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 break-all text-xl font-semibold tracking-tight">{data.name}</h2>
                {data.private ? (
                  <Badge variant="outline" className="gap-1"><Lock />Private</Badge>
                ) : null}
                {data.deprecated ? <Badge variant="destructive">Deprecated</Badge> : null}
                {yanked.has(data.version) ? <Badge variant="destructive">Yanked</Badge> : null}
              </div>
              {data.description ? <p className="mt-1 text-sm text-muted-foreground">{data.description}</p> : null}
            </div>
            <Select value={selectHasValue ? selectValue : data.version} onValueChange={selectVersion}>
              <SelectTrigger className="w-52" aria-label="Version">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-[calc(100vh-4rem)]">
                {distTagEntries.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel>Tags</SelectLabel>
                    {distTagEntries.map(([tag, version]) => (
                      <SelectItem key={`tag:${tag}`} value={tag}>{tag} ({version})</SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
                <SelectGroup>
                  <SelectLabel>Versions</SelectLabel>
                  {sortedVersions.filter(version => !distTagEntries.some(([tag]) => tag === version)).map(version => (
                    <SelectItem key={version} value={version}>
                      {version}{yanked.has(version) ? ' (yanked)' : ''}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {data.deprecated ? (
            <InlineNotice tone="error">
              <span className="font-medium">This package is deprecated.</span>
              {data.deprecatedMessage ? <> {data.deprecatedMessage}</> : null}
            </InlineNotice>
          ) : null}

          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            <MetaItem icon={<Tag size={14} />} label="Version"><span className="font-mono text-xs">{data.version}</span></MetaItem>
            <MetaItem icon={<Calendar size={14} />} label="Released">{formatRegistryDate(data.releaseDate)}</MetaItem>
            <MetaItem icon={<Download size={14} />} label="Downloads">{data.downloads.toLocaleString()} downloads</MetaItem>
            {data.license ? <MetaItem icon={<Scale size={14} />} label="License">{data.license}</MetaItem> : null}
            {data.maintainers.length > 0 ? (
              <div className="min-w-0 text-sm text-muted-foreground">Maintainers: {formatMaintainers(data.maintainers)}</div>
            ) : null}
          </div>

          {data.website || data.git ? (
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">
              {data.website ? (
                <div className="flex min-w-0 items-start gap-1.5"><Globe size={14} className="mt-0.5 shrink-0" /><UrlText value={data.website} /></div>
              ) : null}
              {data.git ? (
                <div className="flex min-w-0 items-start gap-1.5"><GitBranch size={14} className="mt-0.5 shrink-0" /><UrlText value={data.git} /></div>
              ) : null}
            </div>
          ) : null}

          {isSystemConnected && systemName ? (
            <ReleaseInstallStatus
              systemName={systemName}
              status={installStatus}
              installedVersion={installedPackage?.version}
              releaseVersion={data.version}
              onInstall={overwrite => openInstallCommand(data, overwrite)}
            />
          ) : null}

          {data.keywords.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {data.keywords.map(keyword => (
                <Badge key={keyword} variant="secondary" asChild>
                  <Link to={`/registry?keywords=${encodeURIComponent(keyword)}`}>{keyword}</Link>
                </Badge>
              ))}
            </div>
          ) : null}
        </header>

        <Tabs value={visibleTab} onValueChange={value => setActiveTab(value as PackageTab)} className="min-h-[280px] flex-1 gap-2">
          <div className="shrink-0 overflow-x-auto">
            <TabsList>
              <TabsTrigger value="readme" className="px-3">README</TabsTrigger>
              {data.hasLicenseFiles ? <TabsTrigger value="license" className="px-3">License</TabsTrigger> : null}
              <TabsTrigger value="versions" className="px-3">Versions ({data.versions.length})</TabsTrigger>
              <TabsTrigger value="dependencies" className="px-3">Dependencies ({data.dependencies.length})</TabsTrigger>
              <TabsTrigger value="manifest" className="px-3">Manifest</TabsTrigger>
              <TabsTrigger value="contents" className="px-3">Contents</TabsTrigger>
              <TabsTrigger value="compare" className="px-3">Compare</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="readme" className="min-h-0 overflow-auto rounded-md border border-border bg-card">
            {renderReadme()}
          </TabsContent>
          {data.hasLicenseFiles ? (
            <TabsContent value="license" className="min-h-0 overflow-auto rounded-md border border-border bg-card">
              {renderLicense(data)}
            </TabsContent>
          ) : null}
          <TabsContent value="versions" className="min-h-0 overflow-auto rounded-md border border-border bg-card">
            {renderVersions(data)}
          </TabsContent>
          <TabsContent value="dependencies" className="min-h-0 overflow-auto rounded-md border border-border bg-card">
            {renderDependencies(data)}
          </TabsContent>
          <TabsContent value="manifest" className="min-h-0 overflow-auto rounded-md border border-border bg-card">
            {renderManifest(data)}
          </TabsContent>
          <TabsContent value="contents" className="flex min-h-0 min-w-0 flex-col gap-3">
            {renderContents()}
          </TabsContent>
          <TabsContent value="compare" className="flex min-h-0 min-w-0 flex-col gap-3">
            {renderCompare()}
          </TabsContent>
        </Tabs>
      </>
    );
  };

  return (
    <>
      <div className="flex h-full min-h-0 flex-col gap-4 pb-16">
        {renderContent()}
      </div>
      <FloatingActionFooter onBack={goBack} />
    </>
  );
}
