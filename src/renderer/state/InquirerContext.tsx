import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import type { WireQuestion } from '../../shared/ipc-types';

interface InquirerContextValue {
  currentQuestion: WireQuestion | null;
  isWaiting: boolean;
  submitAnswer: (answer: unknown) => void;
  cancelQuestion: () => void;
  clearQuestion: () => void;
  search: (term: string) => Promise<Array<{ name: string; value: unknown }>>;
}

export const InquirerContext = createContext<InquirerContextValue | null>(null);

export function InquirerProvider({ children }: { children: ReactNode }): JSX.Element {
  const [currentQuestion, setCurrentQuestion] = useState<WireQuestion | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);

  useEffect(() => {
    return window.electronAPI.onInquirerQuestion((payload: WireQuestion) => {
      setCurrentQuestion(payload);
      setIsWaiting(true);
    });
  }, []);

  useEffect(() => {
    return window.electronAPI.onInquirerResolved((payload) => {
      setCurrentQuestion(current => {
        if (current?.id !== payload.id) return current;
        setIsWaiting(false);
        return null;
      });
    });
  }, []);

  useEffect(() => {
    return window.electronAPI.onInquirerPrefix(() => {
      // prefix changes could update question modal header if needed
    });
  }, []);

  // Validation errors are handled by LoggerPage

  const submitAnswer = useCallback((answer: unknown) => {
    if (currentQuestion) {
      window.electronAPI.sendInquirerAnswer(currentQuestion.id, answer);
    }
  }, [currentQuestion]);

  const cancelQuestion = useCallback(() => {
    if (currentQuestion) {
      window.electronAPI.cancelInquirer(currentQuestion.id);
      setCurrentQuestion(null);
      setIsWaiting(false);
    }
  }, [currentQuestion]);

  const clearQuestion = useCallback(() => {
    setCurrentQuestion(null);
    setIsWaiting(false);
  }, [currentQuestion]);

  const search = useCallback(async (term: string): Promise<Array<{ name: string; value: unknown }>> => {
    if (currentQuestion) {
      const result = await window.electronAPI.searchInquirer(currentQuestion.id, term);
      return result.results;
    }
    return [];
  }, [currentQuestion]);

  return (
    <InquirerContext.Provider value={{ currentQuestion, isWaiting, submitAnswer, cancelQuestion, clearQuestion, search }}>
      {children}
    </InquirerContext.Provider>
  );
}

export function useInquirer(): InquirerContextValue {
  const ctx = useContext(InquirerContext);
  if (!ctx) throw new Error('useInquirer must be used within InquirerProvider');
  return ctx;
}
