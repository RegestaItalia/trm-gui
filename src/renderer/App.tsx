import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { HashRouter, Routes, Route, NavLink } from 'react-router-dom';
import type { Message } from 'trm-registry-types';
import { CommandProvider, useCommand } from './state/CommandContext';
import { LoggerProvider, useLogger } from './state/LoggerContext';
import { InquirerProvider, useInquirer } from './state/InquirerContext';
import { ConnectionProvider, useConnection } from './state/ConnectionContext';
import { DashboardComparisonProvider, useDashboardComparison } from './state/DashboardComparisonContext';
import { Sidebar } from './components/Sidebar';
import { LoggerPage } from './pages/LoggerPage';
import { DashboardPage } from './pages/DashboardPage';
import { SystemAliasesPage } from './pages/SystemAliasesPage';
import { RegistriesPage } from './pages/RegistriesPage';
import { ManifestPage } from './pages/ManifestPage';
import { DirtyEntriesPage } from './pages/DirtyEntriesPage';
import { ComparePage } from './pages/ComparePage';
import { CompareReleasesPage } from './pages/CompareReleasesPage';
import { PackageContentFormPage } from './pages/PackageContentFormPage';
import { PackageContentPage } from './pages/PackageContentPage';
import { ChangelogPage } from './pages/ChangelogPage';
import { SettingsPage } from './pages/SettingsPage';
import { LogsPage } from './pages/LogsPage';
import { CommandPage } from './pages/CommandPage';
import { RegistryPage } from './pages/RegistryPage';
import { RegistryPackagePage } from './pages/RegistryPackagePage';
import { ActivityRibbon } from './components/ActivityRibbon';
import { AlertTriangle, HelpCircle, Info, LayoutDashboard, Library, MessageCircle, Minus, Sparkles, Square, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Button } from './components/ui/button';
import { Badge } from './components/ui/badge';
import { ReadmeRenderer } from './components/ReadmeRenderer';
import type { ApplicationInfo, LoggerEventPayload, SoftwareUpdateInfo, SystemPackageUpdateInfo, SystemPackageUpdateType } from '../shared/ipc-types';
import {
  ensureDashboardDataCacheKey,
  getCachedDashboardData,
  getDashboardCacheKey,
  requestDashboardData,
  subscribeToDashboardData,
} from './state/dashboardDataCache';
import headerLogoUrl from './assets/header.svg';

const BLOCKED_SURFACE_STYLE: CSSProperties = {
  pointerEvents: 'none',
  opacity: 0.4,
  transition: 'opacity 0.2s',
};

const NO_DRAG_STYLE = { WebkitAppRegion: 'no-drag' } as const;

function BlockedSurface({
  blocked,
  children,
  className,
  style,
}: {
  blocked: boolean;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <div className={className} style={blocked ? { ...style, ...BLOCKED_SURFACE_STYLE } : style}>
      {children}
    </div>
  );
}

function WindowsWindowControls(): JSX.Element | null {
  if (window.electronAPI.platform !== 'win32') return null;

  return (
    <div className="ml-2 flex h-12 shrink-0 items-stretch" style={{ WebkitAppRegion: 'no-drag' } as any}>
      <button
        type="button"
        title="Minimize"
        aria-label="Minimize window"
        className="flex h-12 w-11 cursor-pointer items-center justify-center text-white/80 transition-colors hover:bg-white/12 hover:text-white"
        onClick={() => window.electronAPI.windowControl('minimize')}
      >
        <Minus size={16} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        title="Maximize"
        aria-label="Maximize window"
        className="flex h-12 w-11 cursor-pointer items-center justify-center text-white/80 transition-colors hover:bg-white/12 hover:text-white"
        onClick={() => window.electronAPI.windowControl('maximize')}
      >
        <Square size={13} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        title="Close"
        aria-label="Close window"
        className="flex h-12 w-11 cursor-pointer items-center justify-center text-white/80 transition-colors hover:bg-[#c42b1c] hover:text-white"
        onClick={() => window.electronAPI.windowControl('close')}
      >
        <X size={17} strokeWidth={1.8} />
      </button>
    </div>
  );
}

interface SoftwareUpdateChangelog {
  title?: string;
  badge?: ReactNode;
  content?: string;
}

const SYSTEM_UPDATE_BADGES: Record<SystemPackageUpdateType, { label: string; className: string }> = {
  required: { label: 'Required', className: 'bg-destructive/10 text-destructive dark:bg-destructive/20' },
  major: { label: 'Major release', className: 'bg-primary/10 text-primary' },
  minor: { label: 'Minor release', className: 'bg-primary/10 text-primary' },
  patch: { label: 'Patch · optional', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' },
};

function SystemUpdateBadge({ updateType }: { updateType: SystemPackageUpdateType }): JSX.Element {
  const badge = SYSTEM_UPDATE_BADGES[updateType];
  return <Badge className={badge.className}>{badge.label}</Badge>;
}

function SoftwareUpdateDialog({
  open,
  onOpenChange,
  title,
  description,
  notice,
  changelogs,
  dismissLabel = 'Dismiss',
  onUpdate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  notice?: ReactNode;
  changelogs: SoftwareUpdateChangelog[];
  dismissLabel?: string;
  onUpdate: () => void;
}): JSX.Element {
  const updateButtonRef = useRef<HTMLButtonElement | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(75vh,620px)] max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-2xl"
        onOpenAutoFocus={event => {
          event.preventDefault();
          updateButtonRef.current?.focus();
        }}
      >
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </div>
          <DialogHeader className="gap-1">
            <DialogTitle className="text-lg">{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
        </div>
        {notice ? <div className="shrink-0">{notice}</div> : null}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto pr-1">
          {changelogs.map((changelog, index) => (
            <section key={changelog.title ?? index}>
              {changelog.title || changelog.badge ? (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {changelog.title ? <h3 className="text-sm font-semibold">{changelog.title}</h3> : null}
                  {changelog.badge}
                </div>
              ) : null}
              {typeof changelog.content === 'string' && changelog.content.trim() ? (
                <ReadmeRenderer content={changelog.content} />
              ) : (
                <p className="text-sm text-muted-foreground">Changelog not available</p>
              )}
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {dismissLabel}
          </Button>
          <Button ref={updateButtonRef} type="button" onClick={onUpdate}>
            Update now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SystemUpdateNotice({ updates }: { updates: SystemPackageUpdateInfo[] }): JSX.Element | null {
  const requiredUpdate = updates.find(update => update.updateType === 'required');
  if (requiredUpdate) {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <p>
          <span className="font-semibold">Update required.</span>{' '}
          The installed trm-core requires trm-server {requiredUpdate.requiredServerRange ?? 'in a newer version'}, which this system
          doesn&apos;t meet. Update before using TRM with this system.
        </p>
      </div>
    );
  }
  if (updates.length > 0 && updates.every(update => update.updateType === 'patch')) {
    return (
      <div className="flex items-start gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          <span className="font-semibold">Patch release.</span>{' '}
          This update only contains minor fixes: it&apos;s optional and can be safely skipped.
        </p>
      </div>
    );
  }
  return null;
}

function getSystemUpdatesKey(systemName: string | undefined, updates: SystemPackageUpdateInfo[]): string {
  return [systemName ?? '', ...updates.map(update => `${update.name}@${update.latestVersion}`).sort()].join('|');
}

function AppShell(): JSX.Element {
  const { commandState, executeCommand } = useCommand();
  const { toastEntries, addEntry, clear, consumeToastEntries, startSession, endSession, currentSession, setCurrentSessionFile, importSession, markSessionError, recordDetachedSession } = useLogger();
  const { clearQuestion, currentQuestion, isWaiting } = useInquirer();
  const {
    isSystemConnected,
    isSystemConnecting,
    systemName,
    systemType,
    isRegistryConnecting,
    isRegistryAuthenticating,
    systemLogSessionId,
    systemLogFilePath,
    registryLogSessionId,
    registryLogFilePath,
    isRegistryConnected,
    registryMessages,
    connectSystem,
    connectRegistry,
  } = useConnection();
  const {
    isComparing,
    comparisonLogSessionId,
    comparisonLogFilePath,
  } = useDashboardComparison();
  const prevActionRef = useRef(false);
  const importedStartupRef = useRef(false);
  const softwareUpdateRequestedRef = useRef(false);
  const shownSystemUpdatesKeyRef = useRef<string | null>(null);
  const autoConnectSequenceStartedRef = useRef(false);
  const wasSystemConnectingRef = useRef(false);
  const registryMessageButtonRef = useRef<HTMLButtonElement | null>(null);
  const registryMessagePopoverRef = useRef<HTMLDivElement | null>(null);
  const previousRegistryMessageCountRef = useRef(0);
  const [primitiveLoggerVisible, setPrimitiveLoggerVisible] = useState(false);
  const [isRegistryMessagesOpen, setIsRegistryMessagesOpen] = useState(false);
  const [unreadRegistryMessageCount, setUnreadRegistryMessageCount] = useState(0);
  const [softwareUpdate, setSoftwareUpdate] = useState<SoftwareUpdateInfo | null>(null);
  const [isSoftwareUpdateOpen, setIsSoftwareUpdateOpen] = useState(false);
  const [isSystemUpdateOpen, setIsSystemUpdateOpen] = useState(false);
  const [isSoftwareUpdateProgressOpen, setIsSoftwareUpdateProgressOpen] = useState(false);
  const [softwareUpdateProgress, setSoftwareUpdateProgress] = useState(0);
  const [softwareUpdateError, setSoftwareUpdateError] = useState<string | null>(null);
  const [applicationInfo, setApplicationInfo] = useState<ApplicationInfo | null>(null);
  const [isApplicationInfoOpen, setIsApplicationInfoOpen] = useState(false);
  const cachedDashboardData = useSyncExternalStore(
    subscribeToDashboardData,
    getCachedDashboardData,
    getCachedDashboardData,
  );
  const isSystemDependencyInfoPending = isSystemConnected && !cachedDashboardData?.packages;
  const systemUpdates = cachedDashboardData?.systemUpdates ?? [];
  const systemUpdatesKey = getSystemUpdatesKey(systemName, systemUpdates);
  // trm-rest depends on trm-server: updating trm-rest updates trm-server too.
  const systemUpdatePackage = systemUpdates.find(update => update.name === 'trm-rest') ?? systemUpdates[0];
  const isSystemUpdateRequired = systemUpdates.some(update => update.updateType === 'required');
  const isSystemUpdatePatchOnly = systemUpdates.length > 0 && systemUpdates.every(update => update.updateType === 'patch');

  const isStartup = commandState.command === 'Startup';
  const isForegroundActionRunning = isStartup
    ? commandState.status === 'running'
    : commandState.status === 'running' || commandState.status === 'waiting-question';
  const isCommandSettled = commandState.status === 'completed' || commandState.status === 'error';
  const isPrimitiveActionActive = isSystemConnecting || isRegistryConnecting || isRegistryAuthenticating || isComparing;
  const hasActiveQuestion = Boolean(currentQuestion && isWaiting);
  const isActionActive = isForegroundActionRunning || isCommandSettled || isPrimitiveActionActive;
  const showLoggerFeed = isForegroundActionRunning || isCommandSettled || (isPrimitiveActionActive && (hasActiveQuestion || primitiveLoggerVisible));
  const shellButtonsBlocked = showLoggerFeed;
  const connectionButtonsBlocked = shellButtonsBlocked || isPrimitiveActionActive;
  const activityRibbonBlocked = shellButtonsBlocked && !isCommandSettled;
  const activeActionName = (isSystemConnecting ? 'Connect to SAP System' : '')
    || (isRegistryConnecting ? 'Connect to Registry' : '')
    || (isRegistryAuthenticating ? 'Sign in to Registry' : '')
    || (isComparing ? 'Compare Dashboard System' : '')
    || commandState.command
    || 'Action';
  const isMac = window.electronAPI.platform === 'darwin';
  const hasSelectedRegistry = registryMessages !== undefined;
  const visibleRegistryMessages = registryMessages ?? [];

  useEffect(() => {
    if (!hasSelectedRegistry) {
      previousRegistryMessageCountRef.current = 0;
      setIsRegistryMessagesOpen(false);
      setUnreadRegistryMessageCount(0);
      return;
    }

    const previousCount = previousRegistryMessageCountRef.current;
    const nextCount = visibleRegistryMessages.length;
    previousRegistryMessageCountRef.current = nextCount;

    if (isRegistryMessagesOpen) {
      setUnreadRegistryMessageCount(0);
      return;
    }

    if (nextCount > previousCount) {
      setUnreadRegistryMessageCount(currentCount => currentCount + (nextCount - previousCount));
      return;
    }

    if (nextCount < previousCount) {
      setUnreadRegistryMessageCount(currentCount => Math.min(currentCount, nextCount));
    }
  }, [hasSelectedRegistry, isRegistryMessagesOpen, visibleRegistryMessages.length]);

  useEffect(() => {
    if (!isRegistryMessagesOpen) return;

    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (registryMessageButtonRef.current?.contains(target)) return;
      if (registryMessagePopoverRef.current?.contains(target)) return;
      setIsRegistryMessagesOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setIsRegistryMessagesOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isRegistryMessagesOpen]);

  useEffect(() => {
    if (importedStartupRef.current) return;
    importedStartupRef.current = true;
    void window.electronAPI.getStartupLogSession().then(payload => {
      if (!payload) return;
      importSession(payload.session, payload.entries);
    });
  }, [importSession]);

  useEffect(() => {
    if (softwareUpdateRequestedRef.current) return;
    softwareUpdateRequestedRef.current = true;
    void window.electronAPI.getSoftwareUpdate()
      .then(update => {
        setSoftwareUpdate(update);
        setIsSoftwareUpdateOpen(update.updateAvailable);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (isSystemDependencyInfoPending) return;
    void window.electronAPI.getApplicationInfo()
      .then(setApplicationInfo)
      .catch(() => undefined);
  }, [cachedDashboardData?.packages, isSystemConnected, isSystemDependencyInfoPending]);

  useEffect(() => window.electronAPI.onSoftwareUpdateProgress(progress => {
    setSoftwareUpdateProgress(Math.max(0, Math.min(100, progress.percent)));
  }), []);

  const beginSoftwareUpdateDownload = (): void => {
    setIsSoftwareUpdateOpen(false);
    setIsSoftwareUpdateProgressOpen(true);
    setSoftwareUpdateProgress(0);
    setSoftwareUpdateError(null);
    void window.electronAPI.downloadSoftwareUpdate()
      .then(result => {
        if (result.cancelled) {
          setIsSoftwareUpdateProgressOpen(false);
        }
      })
      .catch((error: unknown) => {
        setSoftwareUpdateError(error instanceof Error ? error.message : 'Unable to download the software update.');
      });
  };

  useEffect(() => {
    if (!isSystemConnected || systemUpdates.length === 0) return;
    if (shownSystemUpdatesKeyRef.current === systemUpdatesKey) return;
    shownSystemUpdatesKeyRef.current = systemUpdatesKey;
    setIsSystemUpdateOpen(true);
  }, [isSystemConnected, systemUpdates.length, systemUpdatesKey]);

  const beginSystemUpdate = async (): Promise<void> => {
    if (!systemUpdatePackage) return;
    setIsSystemUpdateOpen(false);
    clear();
    const result = await executeCommand('update', {
      package: systemUpdatePackage.name,
      version: systemUpdatePackage.latestVersion,
    });
    if (!result.success) return;
    // The worker reconnected the system after the update; reload its packages.
    // Go through the cache: it drops the outdated rows now and the dashboard waits for this read.
    ensureDashboardDataCacheKey(getDashboardCacheKey(systemName, systemType));
    const refreshResult = await requestDashboardData(true);
    if (refreshResult.logSessionId || refreshResult.logFilePath) {
      recordDetachedSession('Refresh Dashboard', {
        logSessionId: refreshResult.logSessionId,
        logFilePath: refreshResult.logFilePath,
      }, refreshResult.connected ? 'completed' : 'error');
    }
  };

  useEffect(() => {
    if (autoConnectSequenceStartedRef.current) return;
    autoConnectSequenceStartedRef.current = true;

    void window.electronAPI.getSettings()
      .then(async settings => {
        const registryAlias = settings.guiRegistryAutoConnect === true ? settings.guiRegistryAutoConnectAlias?.trim() : undefined;
        const systemAlias = settings.guiSystemAutoConnect === true ? settings.guiSystemAutoConnectAlias?.trim() : undefined;

        if (registryAlias) {
          await connectRegistry({ alias: registryAlias });
        }

        if (systemAlias) {
          await connectSystem({ alias: systemAlias });
        }
      })
      .catch(() => undefined);
  }, [connectRegistry, connectSystem]);

  useEffect(() => {
    const finishedSystemConnect = wasSystemConnectingRef.current && !isSystemConnecting && isSystemConnected;
    wasSystemConnectingRef.current = isSystemConnecting;
    if (!finishedSystemConnect) return;

    ensureDashboardDataCacheKey(getDashboardCacheKey(systemName, systemType));
    void requestDashboardData(false)
      .then(data => {
        if (!data.logSessionId && !data.logFilePath) return;
        recordDetachedSession('Load Dashboard', {
          logSessionId: data.logSessionId,
          logFilePath: data.logFilePath,
        }, data.connected ? 'completed' : 'error');
      })
      .catch(() => undefined);
  }, [isSystemConnected, isSystemConnecting, recordDetachedSession, systemName, systemType]);

  useEffect(() => {
    if (commandState.status === 'error') {
      markSessionError();
    }
  }, [commandState.status, markSessionError]);

  useEffect(() => {
    if (!isPrimitiveActionActive) {
      setPrimitiveLoggerVisible(false);
    }
  }, [isPrimitiveActionActive]);

  useEffect(() => {
    if (isPrimitiveActionActive && hasActiveQuestion) {
      setPrimitiveLoggerVisible(true);
    }
  }, [hasActiveQuestion, isPrimitiveActionActive]);

  useEffect(() => {
    if (isActionActive) {
      if (!currentSession || currentSession.action !== activeActionName) {
        if (currentSession) {
          endSession();
        }
        startSession(activeActionName, {
          logSessionId: commandState.logSessionId,
          logFilePath: commandState.logFilePath,
        });
      } else if (commandState.logSessionId && !currentSession.logSessionId) {
        setCurrentSessionFile({
          logSessionId: commandState.logSessionId,
          logFilePath: commandState.logFilePath,
        });
      }
    }
    if (!isActionActive && prevActionRef.current) {
      const logSessionId = commandState.logSessionId || comparisonLogSessionId || systemLogSessionId || registryLogSessionId;
      const logFilePath = commandState.logFilePath || comparisonLogFilePath || systemLogFilePath || registryLogFilePath;
      if (logSessionId) {
        setCurrentSessionFile({
          logSessionId,
          logFilePath,
        });
      }
      clearQuestion();
      endSession();
    }
    prevActionRef.current = isActionActive;
  }, [
    isActionActive,
    activeActionName,
    startSession,
    endSession,
    clearQuestion,
    currentSession,
    commandState.logSessionId,
    commandState.logFilePath,
    systemLogSessionId,
    systemLogFilePath,
    registryLogSessionId,
    registryLogFilePath,
    comparisonLogSessionId,
    comparisonLogFilePath,
    setCurrentSessionFile,
  ]);

  useEffect(() => {
    return window.electronAPI.onLoggerEvent((payload: LoggerEventPayload) => {
      const isPrimitiveOutcome = isPrimitiveActionActive && (payload.type === 'success' || payload.type === 'error');
      addEntry(payload.type as any, payload.text, {
        id: payload.id,
        header: payload.header,
        data: payload.data,
        response: payload.response,
        treeData: payload.treeData,
        progress: payload.progress,
        transport: payload.transport,
        debug: payload.debug,
        important: payload.important,
        logSessionId: payload.logSessionId,
        logFilePath: payload.logFilePath,
        toast: !payload.debug && (!showLoggerFeed || isPrimitiveOutcome),
      });
    });
  }, [addEntry, isPrimitiveActionActive, showLoggerFeed]);

  const toggleRegistryMessages = (): void => {
    setIsRegistryMessagesOpen(current => {
      const next = !current;
      if (next) {
        setUnreadRegistryMessageCount(0);
      }
      return next;
    });
  };

  const getRegistryMessageTone = (message: Message): string => {
    switch (message.type) {
      case 'ERROR':
        return 'border-red-200/80 bg-red-50 text-red-800';
      case 'WARNING':
        return 'border-amber-200/80 bg-amber-50 text-amber-800';
      default:
        return 'border-sky-200/80 bg-sky-50 text-sky-800';
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden">
      <header
        className={`fixed top-0 left-0 right-0 z-50 flex h-12 items-center border-b border-[#497487] bg-[#5f8799] text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] ${isMac ? 'pl-[104px]' : 'pl-4'} ${window.electronAPI.platform === 'win32' ? 'pr-0' : 'pr-4'}`}
        style={{
          WebkitAppRegion: 'drag',
        } as any}
      >
        <BlockedSurface blocked={shellButtonsBlocked} className="flex h-full flex-1 items-center justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <img src={headerLogoUrl} alt="TRM" className="h-7 w-auto shrink-0" />
            <nav className="hidden md:flex items-center gap-1 ml-4" style={{ WebkitAppRegion: 'no-drag' } as any}>
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    isActive ? 'bg-white/12 text-white' : 'text-white/68 hover:bg-white/8 hover:text-white'
                  }`
                }
              >
                <LayoutDashboard size={14} />
                Dashboard
              </NavLink>
              <NavLink
                to="/registry"
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    isActive ? 'bg-white/12 text-white' : 'text-white/68 hover:bg-white/8 hover:text-white'
                  }`
                }
              >
                <Library size={14} />
                Registry
              </NavLink>
            </nav>
          </div>
          <div className="flex items-center gap-2" style={NO_DRAG_STYLE as any}>
            {hasSelectedRegistry ? (
              <div className="relative">
                <button
                  ref={registryMessageButtonRef}
                  type="button"
                  aria-label="Registry messages"
                  aria-haspopup="dialog"
                  aria-expanded={isRegistryMessagesOpen}
                  className="relative cursor-pointer rounded p-1.5 text-white/68 transition-colors hover:bg-white/8 hover:text-white"
                  onClick={toggleRegistryMessages}
                >
                  <MessageCircle size={16} />
                  {unreadRegistryMessageCount > 0 ? (
                    <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-[#d35445] px-1 text-[10px] leading-4 font-semibold text-white">
                      {unreadRegistryMessageCount}
                    </span>
                  ) : null}
                </button>
                {isRegistryMessagesOpen ? (
                  <div
                    ref={registryMessagePopoverRef}
                    role="dialog"
                    aria-label="Registry messages"
                    className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-[0_16px_40px_rgba(15,23,42,0.22)]"
                  >
                    <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
                      Registry Messages
                    </div>
                    {visibleRegistryMessages.length === 0 ? (
                      <div className="px-4 py-5 text-sm text-slate-500">No registry messages</div>
                    ) : (
                      <div className="max-h-80 overflow-y-auto p-4">
                        <div className="space-y-3">
                          {visibleRegistryMessages.map((message, index) => (
                            <div
                              key={`${message.type}-${message.text}-${index}`}
                              className={`rounded-lg border px-3 py-2 text-sm ${getRegistryMessageTone(message)}`}
                            >
                              <div className="mb-1 text-[11px] font-semibold tracking-[0.08em]">
                                {message.type}
                              </div>
                              <div className="whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-900">
                                {message.text}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              title="About TRM GUI"
              aria-label="About TRM GUI"
              className="cursor-pointer rounded p-1.5 text-white/68 transition-colors hover:bg-white/8 hover:text-white"
              onClick={() => {
                setIsApplicationInfoOpen(true);
                if (isSystemDependencyInfoPending) return;
                void window.electronAPI.getApplicationInfo()
                  .then(setApplicationInfo)
                  .catch(() => undefined);
              }}
            >
              <HelpCircle size={16} />
            </button>
          </div>
          <WindowsWindowControls />
        </BlockedSurface>
      </header>

      <BlockedSurface blocked={shellButtonsBlocked}>
        <Sidebar
          connectionBlocked={connectionButtonsBlocked}
          softwareUpdate={softwareUpdate}
          onSoftwareUpdateClick={() => setIsSoftwareUpdateOpen(true)}
        />
      </BlockedSurface>

      <main className="ml-[264px] mt-12 h-[calc(100vh-48px)] min-h-0 overflow-hidden relative">
        {showLoggerFeed ? (
          <div className="absolute inset-0">
            <LoggerPage />
          </div>
        ) : (
          <BlockedSurface blocked={shellButtonsBlocked} className="h-full min-h-0 overflow-x-hidden overflow-y-auto p-5">
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/system-aliases" element={<SystemAliasesPage />} />
              <Route path="/registries" element={<RegistriesPage />} />
              <Route path="/manifest" element={<ManifestPage />} />
              <Route path="/dirty-entries" element={<DirtyEntriesPage />} />
              <Route path="/changelog" element={<ChangelogPage />} />
              <Route path="/registry" element={<RegistryPage />} />
              <Route path="/registry/package/*" element={<RegistryPackagePage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/compare-releases" element={<CompareReleasesPage />} />
              <Route path="/package-content" element={<PackageContentFormPage />} />
              <Route path="/package-content/view" element={<PackageContentPage />} />
              <Route path="/commands/:commandId" element={<CommandPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/logs" element={<LogsPage />} />
            </Routes>
          </BlockedSurface>
        )}
      </main>

      <BlockedSurface blocked={activityRibbonBlocked}>
        <ActivityRibbon entries={toastEntries.filter(entry => !entry.debug)} onConsume={consumeToastEntries} />
      </BlockedSurface>

      <SoftwareUpdateDialog
        open={isSoftwareUpdateOpen}
        onOpenChange={setIsSoftwareUpdateOpen}
        title={`TRM GUI v${softwareUpdate?.latestVersion} is ready`}
        description={<>Review what&apos;s new, then update when you&apos;re ready.</>}
        changelogs={[{ content: softwareUpdate?.changelog }]}
        onUpdate={beginSoftwareUpdateDownload}
      />

      <SoftwareUpdateDialog
        open={isSystemUpdateOpen && !isSoftwareUpdateOpen && !isSoftwareUpdateProgressOpen && !showLoggerFeed && systemUpdates.length > 0}
        onOpenChange={setIsSystemUpdateOpen}
        title={`${systemUpdates.map(update => `${update.name} v${update.latestVersion}`).join(' and ')} ${systemUpdates.length > 1 ? 'are' : 'is'} ${isSystemUpdateRequired ? 'required' : 'ready'}`}
        description={isSystemUpdateRequired
          ? <>Review what&apos;s new, then update the system.</>
          : <>Review what&apos;s new, then update when you&apos;re ready.</>}
        notice={<SystemUpdateNotice updates={systemUpdates} />}
        changelogs={systemUpdates.map(update => ({
          title: systemUpdates.length > 1 ? `${update.name} v${update.latestVersion}` : undefined,
          badge: <SystemUpdateBadge updateType={update.updateType} />,
          content: update.changelog,
        }))}
        dismissLabel={isSystemUpdateRequired ? 'Not now' : isSystemUpdatePatchOnly ? 'Skip' : 'Dismiss'}
        onUpdate={() => void beginSystemUpdate()}
      />

      <Dialog open={isApplicationInfoOpen} onOpenChange={setIsApplicationInfoOpen}>
        <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>TRM GUI v{applicationInfo?.guiVersion ?? '…'}</DialogTitle>
            <DialogDescription>
              Installed TRM GUI components and loaded plugins.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-6 overflow-y-auto pr-1">
            <section>
              <h3 className="mb-2 text-sm font-semibold">Dependencies</h3>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Package</th>
                      <th className="px-3 py-2 font-medium">Required</th>
                      <th className="px-3 py-2 font-medium">Installed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {applicationInfo?.dependencies.map(dependency => (
                      <tr key={dependency.name} className="border-t">
                        <td className="px-3 py-2 font-medium">{dependency.name}</td>
                        <td className="px-3 py-2 font-mono text-xs">{dependency.requiredVersion ?? '—'}</td>
                        <td className="px-3 py-2 font-mono text-xs">{dependency.installedVersion ?? 'Not found'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            {isSystemDependencyInfoPending ? (
              <section>
                <h3 className="mb-2 text-sm font-semibold">System dependencies</h3>
                <div className="rounded-lg border px-3 py-4 text-sm text-muted-foreground">
                  Refreshing installed system packages…
                </div>
              </section>
            ) : applicationInfo?.systemName && applicationInfo.systemDependencies.length > 0 ? (
              <section>
                <h3 className="mb-2 text-sm font-semibold">System ({applicationInfo.systemName})</h3>
                <div className="overflow-hidden rounded-lg border">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/60 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Package</th>
                        <th className="px-3 py-2 font-medium">Required</th>
                        <th className="px-3 py-2 font-medium">Installed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {applicationInfo.systemDependencies.map(dependency => (
                        <tr key={dependency.name} className="border-t">
                          <td className="px-3 py-2 font-medium">{dependency.name}</td>
                          <td className="px-3 py-2 font-mono text-xs">{dependency.requiredVersion ?? '—'}</td>
                          <td className="px-3 py-2 font-mono text-xs">{dependency.installedVersion ?? 'Not found'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
            <section>
              <h3 className="mb-2 text-sm font-semibold">Loaded plugins</h3>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Plugin</th>
                      <th className="px-3 py-2 font-medium">Version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {applicationInfo?.plugins.length ? applicationInfo.plugins.map(plugin => (
                      <tr key={plugin.name} className="border-t">
                        <td className="px-3 py-2 font-medium">{plugin.name}</td>
                        <td className="px-3 py-2 font-mono text-xs">{plugin.version ?? 'Unknown'}</td>
                      </tr>
                    )) : (
                      <tr className="border-t">
                        <td colSpan={2} className="px-3 py-4 text-center text-muted-foreground">No plugins loaded</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isSoftwareUpdateProgressOpen} onOpenChange={open => {
        if (softwareUpdateError) setIsSoftwareUpdateProgressOpen(open);
      }}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{softwareUpdateError ? 'Download failed' : 'Downloading update'}</DialogTitle>
            <DialogDescription>
              {softwareUpdateError || `Downloading TRM GUI v${softwareUpdate?.latestVersion}…`}
            </DialogDescription>
          </DialogHeader>
          {!softwareUpdateError && (
            <div className="space-y-2">
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-[width] duration-300 ease-(--ease-smooth)" style={{ width: `${softwareUpdateProgress}%` }} />
              </div>
              <p className="text-right text-sm text-muted-foreground">{Math.round(softwareUpdateProgress)}%</p>
            </div>
          )}
          {softwareUpdateError && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsSoftwareUpdateProgressOpen(false)}>
                Done
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function App(): JSX.Element {
  return (
    <HashRouter>
      <ConnectionProvider>
        <DashboardComparisonProvider>
          <LoggerProvider>
            <CommandProvider>
              <InquirerProvider>
                <AppShell />
              </InquirerProvider>
            </CommandProvider>
          </LoggerProvider>
        </DashboardComparisonProvider>
      </ConnectionProvider>
    </HashRouter>
  );
}
