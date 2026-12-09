import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'krr-easy-guide';

interface EasyGuideContextValue {
  easyMode: boolean;
  toggleEasyMode: () => void;
  setEasyMode: (next: boolean) => void;
}

const EasyGuideContext = createContext<EasyGuideContextValue>({
  easyMode: false,
  toggleEasyMode: () => {},
  setEasyMode: () => {},
});

function readInitial(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function EasyGuideProvider({ children }: { children: ReactNode }) {
  const [easyMode, setEasyModeState] = useState<boolean>(readInitial);

  const setEasyMode = useCallback((next: boolean) => {
    setEasyModeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage errors in private browsing.
    }
  }, []);

  const toggleEasyMode = useCallback(() => {
    setEasyModeState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors in private browsing.
      }
      return next;
    });
  }, []);

  return (
    <EasyGuideContext.Provider value={{ easyMode, toggleEasyMode, setEasyMode }}>
      {children}
    </EasyGuideContext.Provider>
  );
}

export function useEasyGuide() {
  return useContext(EasyGuideContext);
}
