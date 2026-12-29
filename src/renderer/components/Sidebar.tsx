import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { ConnectionPanel } from './ConnectionPanel';
import { useCommand } from '../state/CommandContext';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { LayoutDashboard, Settings, ClipboardList, FileSearch, CloudCog, FolderTree, GitCompare, type LucideIcon } from 'lucide-react';
import * as Icons from 'lucide-react';
import type { CommandFieldMetadata, CommandMetadata, SoftwareUpdateInfo } from '../../shared/ipc-types';
import { useState } from 'react';
import { SapCogIcon } from './icons/SapCogIcon';
import { getCachedDashboardData, subscribeToDashboardData } from '../state/dashboardDataCache';
import { useConnection } from '../state/ConnectionContext';

type NavItem = {
  to?: string;
  label: string;
  icon: ReactNode;
  state?: unknown;
  requiresTrmDependencies?: boolean;
};

interface NavSection {
  title: string;
  items: NavItem[];
}

const GROUP_LABELS: Record<string, string> = {
  package: 'Package',
  registry: 'Registry',
  system: 'System',
  utility: 'Utility',
};

const GROUP_ORDER = ['package', 'system', 'registry'];
const UTILITY_GROUP = 'utility';

function formatGroupLabel(group: string): string {
  return GROUP_LABELS[group] || group
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

function commandIcon(name: string): LucideIcon {
  return (Icons as unknown as Record<string, LucideIcon>)[name] || FileSearch;
}

function isGuiRelevant(field: CommandFieldMetadata): boolean {
  return field.guiRelevant !== false;
}

function hasInputFields(command: CommandMetadata): boolean {
  return command.arguments.some(isGuiRelevant) || command.options.some(isGuiRelevant);
}

const FOOTER_ITEMS = [
  { to: '/logs', label: 'Logs', icon: <ClipboardList size={16} /> },
  { to: '/settings', label: 'Settings', icon: <Settings size={16} /> },
];

function SidebarNavItem({ item }: { item: { to: string; label: string; icon: React.ReactNode; state?: unknown; requiresTrmDependencies?: boolean } }): JSX.Element {
  const { commandState, resetCommandState } = useCommand();
  const { isSystemConnected } = useConnection();
  const dashboardData = useSyncExternalStore(
    subscribeToDashboardData,
    getCachedDashboardData,
    getCachedDashboardData
  );
  const isSettledCommand = commandState.status === 'completed' || commandState.status === 'error';
  const isWaitingForTrmDependencies = Boolean(
    item.requiresTrmDependencies
    && isSystemConnected
    && !dashboardData?.packages
  );

  return (
    <NavLink
      to={item.to}
      state={item.state}
      end={item.to === '/'}
      aria-disabled={isWaitingForTrmDependencies}
      onClick={event => {
        if (isWaitingForTrmDependencies) {
          event.preventDefault();
          return;
        }
        if (isSettledCommand) {
          resetCommandState();
        }
      }}
      className={({ isActive }) => cn(
        'mx-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground no-underline transition-[background-color,color] duration-150 ease-(--ease-smooth) hover:bg-muted/70 hover:text-foreground',
        isWaitingForTrmDependencies && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground',
        isActive && 'bg-accent font-semibold text-accent-foreground'
      )}
    >
      <span className="flex items-center justify-center w-5 h-5 text-current">{item.icon}</span>
      <span>{item.label}</span>
    </NavLink>
  );
}

export function Sidebar({
  connectionBlocked = false,
  softwareUpdate,
  onSoftwareUpdateClick,
}: {
  connectionBlocked?: boolean;
  softwareUpdate?: SoftwareUpdateInfo | null;
  onSoftwareUpdateClick?: () => void;
}): JSX.Element {
  const [commands, setCommands] = useState<CommandMetadata[]>([]);

  useEffect(() => {
    void window.electronAPI.getCommandMetadata().then(setCommands);
  }, []);

  const navSections = useMemo<NavSection[]>(() => {
    const visibleCommands = commands.filter(command => command.guiRelevant !== false);
    const commandGroups = [...new Set(visibleCommands.map(command => String(command.group)))];
    const mappedGroups = new Set([...GROUP_ORDER, UTILITY_GROUP]);
    const unknownGroups = commandGroups
      .filter(group => !mappedGroups.has(group))
      .sort((a, b) => formatGroupLabel(a).localeCompare(formatGroupLabel(b)));
    const orderedGroups = [...GROUP_ORDER, ...unknownGroups, UTILITY_GROUP];

    return orderedGroups.map(group => {
      const items: NavItem[] = commands
        .filter(command => command.group === group && command.guiRelevant !== false)
        .sort((a, b) => (b.groupPriority ?? 0) - (a.groupPriority ?? 0) || a.title.localeCompare(b.title))
        .map(command => {
          const Icon = commandIcon(command.icon);
          const hasInputs = hasInputFields(command);
          return {
            to: `/commands/${command.id}`,
            label: command.title,
            icon: <Icon size={16} />,
            state: {
              autoExecute: !hasInputs,
              showAutomaticExecutionConfirm: true,
            },
            requiresTrmDependencies: command.requirements.requiresTrmDependencies,
          };
        });
      // trm-client's `diff` and `content` print to the log: the GUI shows them on its own pages instead.
      if (group === 'registry') {
        items.push({ to: '/compare-releases', label: 'Compare Releases', icon: <GitCompare size={16} /> });
        items.push({ to: '/package-content', label: 'Package Content', icon: <FolderTree size={16} /> });
      }
      return { title: formatGroupLabel(group), items };
    }).filter(section => section.items.length > 0);
  }, [commands]);

  return (
    <aside
      className="fixed left-0 top-[48px] bottom-0 flex w-[264px] flex-col border-r border-sidebar-border bg-sidebar"
    >
      <ConnectionPanel blocked={connectionBlocked} />
      <ScrollArea className="min-h-0 flex-1">
        <nav className="py-2">
          <div>
            <div className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Main
            </div>
            <SidebarNavItem item={{ to: '/', label: 'Dashboard', icon: <LayoutDashboard size={16} /> }} />
            <SidebarNavItem
              item={{
                to: '/system-aliases',
                label: 'System Aliases',
                icon: (
                  <SapCogIcon className="h-4 w-4 shrink-0" />
                ),
              }}
            />
            <SidebarNavItem item={{ to: '/registries', label: 'Registries', icon: <CloudCog size={16} /> }} />
          </div>
          {navSections.map(section => (
            <div key={section.title}>
              <div className="px-4 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {section.title}
              </div>
              {section.items.map(item => (
                <SidebarNavItem
                  key={item.to}
                  item={{
                    to: item.to!,
                    label: item.label,
                    icon: item.icon,
                    state: item.state,
                    requiresTrmDependencies: item.requiresTrmDependencies,
                  }}
                />
              ))}
            </div>
          ))}
        </nav>
      </ScrollArea>
      <nav className="shrink-0 border-t border-border bg-sidebar py-2">
        {FOOTER_ITEMS.map(item => (
          <div key={item.to}>
            <SidebarNavItem item={item} />
            {item.to === '/settings' && (
              softwareUpdate?.updateAvailable && onSoftwareUpdateClick ? (
                <button
                  type="button"
                  className="cursor-pointer px-5 pt-1 text-left text-[10px] font-medium text-primary underline-offset-2 hover:underline"
                  onClick={onSoftwareUpdateClick}
                >
                  v{softwareUpdate.currentVersion} - New version available!
                </button>
              ) : (
                <div className="px-5 pt-1 text-[10px] font-medium text-muted-foreground">
                  v{softwareUpdate?.currentVersion || '…'}{softwareUpdate?.isLatest ? ' - Latest' : ''}
                </div>
              )
            )}
          </div>
        ))}
      </nav>
    </aside>
  );
}
