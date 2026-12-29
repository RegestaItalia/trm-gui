import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { CompareDashboardSystemResponse, DashboardComparisonSystem } from '../../shared/ipc-types';
import { useConnection } from './ConnectionContext';

interface DashboardComparisonContextValue {
  systems: DashboardComparisonSystem[];
  selectedDestinations: string[];
  isComparing: boolean;
  comparisonLogSessionId?: string;
  comparisonLogFilePath?: string;
  compareSystem: () => Promise<CompareDashboardSystemResponse>;
  setSystemSelected: (destination: string, selected: boolean) => void;
}

const DashboardComparisonContext = createContext<DashboardComparisonContextValue | null>(null);

export function DashboardComparisonProvider({ children }: { children: ReactNode }): JSX.Element {
  const { isSystemConnected, systemName, systemType } = useConnection();
  const [systems, setSystems] = useState<DashboardComparisonSystem[]>([]);
  const [selectedDestinations, setSelectedDestinations] = useState<string[]>([]);
  const [isComparing, setIsComparing] = useState(false);
  const [comparisonLogSessionId, setComparisonLogSessionId] = useState<string | undefined>();
  const [comparisonLogFilePath, setComparisonLogFilePath] = useState<string | undefined>();
  const comparisonGenerationRef = useRef(0);

  useEffect(() => {
    comparisonGenerationRef.current += 1;
    setSystems([]);
    setSelectedDestinations([]);
    setIsComparing(false);
    setComparisonLogSessionId(undefined);
    setComparisonLogFilePath(undefined);
  }, [isSystemConnected, systemName, systemType]);

  const compareSystem = useCallback(async (): Promise<CompareDashboardSystemResponse> => {
    if (!isSystemConnected) {
      return { success: false, error: 'Connect to an SAP system before comparing systems.' };
    }
    const comparisonGeneration = comparisonGenerationRef.current;
    setIsComparing(true);
    setComparisonLogSessionId(undefined);
    setComparisonLogFilePath(undefined);
    try {
      const result = await window.electronAPI.compareDashboardSystem();
      if (comparisonGeneration !== comparisonGenerationRef.current) return result;
      setComparisonLogSessionId(result.logSessionId);
      setComparisonLogFilePath(result.logFilePath);
      if (result.success && result.system) {
        const comparedSystem = result.system;
        setSystems(current => {
          const existingIndex = current.findIndex(system => system.destination === comparedSystem.destination);
          if (existingIndex < 0) return [...current, comparedSystem];
          const next = [...current];
          next[existingIndex] = comparedSystem;
          return next;
        });
        setSelectedDestinations(current => (
          current.includes(comparedSystem.destination)
            ? current
            : [...current, comparedSystem.destination]
        ));
      }
      return result;
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (comparisonGeneration === comparisonGenerationRef.current) {
        setIsComparing(false);
      }
    }
  }, [isSystemConnected]);

  const setSystemSelected = useCallback((destination: string, selected: boolean): void => {
    setSelectedDestinations(current => {
      if (selected) return current.includes(destination) ? current : [...current, destination];
      return current.filter(currentDestination => currentDestination !== destination);
    });
  }, []);

  return (
    <DashboardComparisonContext.Provider value={{
      systems,
      selectedDestinations,
      isComparing,
      comparisonLogSessionId,
      comparisonLogFilePath,
      compareSystem,
      setSystemSelected,
    }}>
      {children}
    </DashboardComparisonContext.Provider>
  );
}

export function useDashboardComparison(): DashboardComparisonContextValue {
  const context = useContext(DashboardComparisonContext);
  if (!context) throw new Error('useDashboardComparison must be used within DashboardComparisonProvider');
  return context;
}
