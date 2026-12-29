import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FloatingActionFooter } from '../components/FloatingActionFooter';
import { PackageContentView } from '../components/PackageContentView';
import { InlineNotice } from '../components/RegistryNotices';
import { useLazyRegistryRead } from '../hooks/useLazyRegistryRead';
import { useConnection } from '../state/ConnectionContext';
import { useLogger } from '../state/LoggerContext';
import { RegistryConnectPrompt } from './RegistryPage';
import type { RegistryContentData } from '../../shared/ipc-types';

interface PackageContentLocationState {
  packageName?: string;
  registryName?: string;
  version?: string;
}

export const PACKAGE_CONTENT_STATE_KEY = 'trm:selected-package-content';

function readState(locationState: unknown): PackageContentLocationState {
  if (locationState) return locationState as PackageContentLocationState;
  try {
    return JSON.parse(window.sessionStorage.getItem(PACKAGE_CONTENT_STATE_KEY) || '{}') as PackageContentLocationState;
  } catch {
    return {};
  }
}

/** Content of the package release picked on the Package Content page, read from the connected registry. */
export function PackageContentPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const { recordDetachedSession } = useLogger();
  const { isRegistryConnected, registryName } = useConnection();
  const state = useMemo(() => readState(location.state), [location.state]);
  const packageName = state.packageName ?? '';
  const version = state.version || 'latest';
  const ready = Boolean(packageName && state.registryName);
  // the release is read from the connected registry: only while it is the one it was picked on
  const sameRegistry = isRegistryConnected && registryName === state.registryName;
  const contentKey = ready ? `${state.registryName}\u0000${packageName}\u0000${version}` : null;

  const [content, reloadContent] = useLazyRegistryRead<RegistryContentData>(
    sameRegistry,
    contentKey,
    () => window.electronAPI.registryContent({ name: packageName, version }),
    'Load Registry Package Content',
    recordDetachedSession,
  );

  if (!ready) {
    return (
      <>
        <div className="flex h-full items-center justify-center pb-20">
          <h2 className="text-xl font-semibold">Package content unavailable</h2>
        </div>
        <FloatingActionFooter onBack={() => navigate('/')} />
      </>
    );
  }

  let body: JSX.Element;
  if (!isRegistryConnected) {
    body = <RegistryConnectPrompt />;
  } else if (!sameRegistry) {
    body = <InlineNotice>Connect to registry &quot;{state.registryName}&quot; to view the content of this release.</InlineNotice>;
  } else {
    body = <PackageContentView result={content?.result} resultKey={content?.key ?? ''} onRetry={reloadContent} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{packageName}</h2>
        <span className="font-mono text-sm text-muted-foreground">{version}</span>
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 pb-20">
        {body}
      </div>
      <FloatingActionFooter onBack={() => navigate(-1)} />
    </div>
  );
}
