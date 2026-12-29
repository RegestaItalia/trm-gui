import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConnection } from '../state/ConnectionContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { LogOut, LogIn, RefreshCw, Plug, Cloud, Unplug } from 'lucide-react';
import sapIconUrl from '@/assets/sap.svg';
import {
  ConnectionDisconnectDialog,
  type ConnectionDisconnectTarget,
} from './ConnectionDisconnectDialog';

export function ConnectionPanel({ blocked = false }: { blocked?: boolean }): JSX.Element {
  const navigate = useNavigate();
  const {
    isSystemConnected, systemName, systemType, systemUser, systemClient, isSystemConnecting,
    isRegistryConnected, registryName, registryUser, isRegistryConnecting,
    registryAuthType, isRegistryAuthenticating,
    connectSystem, connectRegistry, loginRegistry,
  } = useConnection();

  const [disconnectTarget, setDisconnectTarget] = useState<ConnectionDisconnectTarget>(null);
  const panelBlocked = blocked;

  return (
    <>
      <div
        className="space-y-2 px-3 py-3"
        style={panelBlocked ? { pointerEvents: 'none', opacity: 0.4, transition: 'opacity 0.2s' } : undefined}
      >
        {/* SAP Connection */}
        <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-2">
          <div className="icon-container h-8 w-8 shrink-0 bg-muted text-muted-foreground">
            <img src={sapIconUrl} alt="" className="block h-5 w-5 object-contain" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 font-semibold text-xs truncate">
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  isSystemConnected ? "bg-emerald-500" : "bg-red-500"
                )}
                aria-hidden="true"
              />
              <span className="truncate">SAP SYSTEM</span>
            </div>
            <div className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {isSystemConnected ? (systemType || 'Connected') : 'Not connected'}
            </div>
            {systemName && (
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mt-0.5 truncate">
                {systemName}{systemClient ? `/${systemClient}` : ''}{systemUser ? ` · ${systemUser}` : ''}
              </div>
            )}
          </div>
          <Button
            variant="outline"
            size="icon"
            className={cn(
              "h-8 w-8 shrink-0 border-primary/40 bg-background text-primary shadow-sm hover:border-primary hover:bg-primary/10 hover:text-primary hover:shadow-md",
              isSystemConnected && "border-destructive/60 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive"
            )}
            onClick={() => isSystemConnected ? setDisconnectTarget('system') : connectSystem()}
            disabled={isSystemConnecting || panelBlocked}
            aria-label={isSystemConnecting ? 'Connecting...' : isSystemConnected ? 'Disconnect' : 'Connect'}
          >
            {isSystemConnecting ? <RefreshCw size={18} className="animate-spin" /> : isSystemConnected ? <Unplug size={18} /> : <Plug size={18} />}
          </Button>
        </div>

        {/* Registry */}
        <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2 py-2">
          <div className="icon-container h-8 w-8 shrink-0 bg-muted text-muted-foreground">
            <Cloud size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 font-semibold text-xs truncate">
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  isRegistryConnected ? "bg-emerald-500" : "bg-muted-foreground/60"
                )}
                aria-hidden="true"
              />
              <span className="truncate">REGISTRY</span>
            </div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mt-0.5 truncate">
              {isRegistryConnected ? (registryName || 'Connected') : 'Not connected'}
            </div>
            {registryUser ? (
              <div className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {registryUser}
              </div>
            ) : isRegistryConnected && registryAuthType && registryAuthType !== 'NO_AUTH' ? (
              <Button
                variant="link"
                size="xs"
                className="mt-0.5 h-auto justify-start p-0 text-[10px] font-semibold uppercase text-primary"
                onClick={() => loginRegistry()}
                disabled={isRegistryAuthenticating || panelBlocked}
              >
                {isRegistryAuthenticating ? <RefreshCw className="animate-spin" /> : <LogIn />}
                Sign in
              </Button>
            ) : null}
          </div>
          <Button
            variant="outline"
            size="icon"
            className={cn(
              "h-8 w-8 shrink-0 border-primary/40 bg-background text-primary shadow-sm hover:border-primary hover:bg-primary/10 hover:text-primary hover:shadow-md",
              isRegistryConnected && "border-destructive/60 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive"
            )}
            onClick={() => isRegistryConnected ? setDisconnectTarget('registry') : connectRegistry()}
            disabled={isRegistryConnecting || isRegistryAuthenticating || panelBlocked}
            aria-label={isRegistryConnecting ? 'Connecting...' : isRegistryConnected ? 'Disconnect' : 'Connect'}
          >
            {isRegistryConnecting ? <RefreshCw size={18} className="animate-spin" /> : isRegistryConnected ? <LogOut size={18} /> : <LogIn size={18} />}
          </Button>
        </div>
      </div>

      <ConnectionDisconnectDialog
        target={disconnectTarget}
        onTargetChange={setDisconnectTarget}
        onDisconnect={() => {
          if (disconnectTarget === 'system') navigate('/');
        }}
      />
    </>
  );
}
