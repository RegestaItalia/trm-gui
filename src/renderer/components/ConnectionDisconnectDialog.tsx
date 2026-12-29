import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConnection } from '../state/ConnectionContext';

export type ConnectionDisconnectTarget = 'system' | 'registry' | null;

export function ConnectionDisconnectDialog({
  target,
  onTargetChange,
  onDisconnect,
}: {
  target: ConnectionDisconnectTarget;
  onTargetChange: (target: ConnectionDisconnectTarget) => void;
  onDisconnect?: () => void;
}): JSX.Element {
  const { registryUser, disconnectSystem, disconnectRegistry, logoutRegistry } = useConnection();

  const confirmDisconnect = (action: 'disconnect' | 'logout' = 'disconnect'): void => {
    let disconnected = false;
    if (target === 'system') {
      disconnectSystem();
      disconnected = true;
    } else if (target === 'registry') {
      if (action === 'logout') {
        void logoutRegistry();
      } else {
        disconnectRegistry();
        disconnected = true;
      }
    }
    if (disconnected) onDisconnect?.();
    onTargetChange(null);
  };

  return (
    <Dialog
      open={target !== null}
      onOpenChange={open => {
        if (!open) onTargetChange(null);
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {target === 'system' ? 'Disconnect from SAP system' : 'Registry connection'}
          </DialogTitle>
          <DialogDescription>
            {target === 'system'
              ? 'Are you sure you want to disconnect from the SAP system?'
              : registryUser
                ? `Disconnect from the registry, or log out as ${registryUser} while keeping the registry connected.`
                : 'Are you sure you want to disconnect from the registry?'}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onTargetChange(null)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => confirmDisconnect('disconnect')}>
            {target === 'registry' ? 'Disconnect from registry' : 'Disconnect'}
          </Button>
          {target === 'registry' && registryUser ? (
            <Button onClick={() => confirmDisconnect('logout')}>
              Log out
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
