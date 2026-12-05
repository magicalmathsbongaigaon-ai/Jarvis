"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  deriveJarvisMachineState,
  type JarvisMachineSnapshot,
  type StateSignals,
} from "@/lib/state-machine";

interface TransitionRecord {
  id: string;
  state: JarvisMachineSnapshot["state"];
  detail: string;
  at: string;
}

interface JarvisStateContextValue {
  snapshot: JarvisMachineSnapshot;
  audioLevel: number;
  history: TransitionRecord[];
  setVoiceSignals: (patch: {
    isListening?: boolean;
    isSpeaking?: boolean;
    isWakeReady?: boolean;
    wakeWordEnabled?: boolean;
    audioLevel?: number;
    voiceError?: string | null;
  }) => void;
  setBrainState: (patch: {
    isThinking?: boolean;
    isSearching?: boolean;
    detail?: string;
    errorMessage?: string | null;
  }) => void;
  beginExecution: (id: string, detail?: string) => void;
  endExecution: (id: string) => void;
  clearError: () => void;
}

const initialSignals: StateSignals = {
  executingCount: 0,
  isSpeaking: false,
  isSearching: false,
  isThinking: false,
  isListening: false,
  isWakeReady: false,
  wakeWordEnabled: true,
  errorMessage: null,
};

const JarvisStateContext = createContext<JarvisStateContextValue | null>(null);

export function JarvisStateProvider({ children }: { children: ReactNode }) {
  const [signals, setSignals] = useState<StateSignals>(initialSignals);
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [brainError, setBrainError] = useState<string | null>(null);
  const [history, setHistory] = useState<TransitionRecord[]>([]);
  const executionsRef = useRef(new Map<string, string>());

  const combinedError = brainError || voiceError;

  const snapshot = useMemo(
    () =>
      deriveJarvisMachineState({
        ...signals,
        errorMessage: combinedError,
      }),
    [signals, combinedError]
  );

  const lastRecordedRef = useRef<string>("");
  useEffect(() => {
    const sig = `${snapshot.state}:${snapshot.detail}`;
    if (sig === lastRecordedRef.current) return;
    lastRecordedRef.current = sig;
    const at = new Date().toISOString();
    queueMicrotask(() => {
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          state: snapshot.state,
          detail: snapshot.detail,
          at,
        },
        ...prev.slice(0, 19),
      ]);
    });
  }, [snapshot.state, snapshot.detail]);

  const setVoiceSignals = useCallback(
    (patch: {
      isListening?: boolean;
      isSpeaking?: boolean;
      isWakeReady?: boolean;
      wakeWordEnabled?: boolean;
      audioLevel?: number;
      voiceError?: string | null;
    }) => {
      if (patch.audioLevel !== undefined) setAudioLevel(patch.audioLevel);
      if (patch.voiceError !== undefined) setVoiceError(patch.voiceError);
      setSignals((prev) => {
        const next: StateSignals = {
          ...prev,
          ...(patch.isListening !== undefined ? { isListening: patch.isListening } : {}),
          ...(patch.isSpeaking !== undefined ? { isSpeaking: patch.isSpeaking } : {}),
          ...(patch.isWakeReady !== undefined ? { isWakeReady: patch.isWakeReady } : {}),
          ...(patch.wakeWordEnabled !== undefined
            ? { wakeWordEnabled: patch.wakeWordEnabled }
            : {}),
        };
        if (
          next.isListening === prev.isListening &&
          next.isSpeaking === prev.isSpeaking &&
          next.isWakeReady === prev.isWakeReady &&
          next.wakeWordEnabled === prev.wakeWordEnabled
        ) {
          return prev;
        }
        return next;
      });
    },
    []
  );

  const setBrainState = useCallback(
    (patch: {
      isThinking?: boolean;
      isSearching?: boolean;
      detail?: string;
      errorMessage?: string | null;
    }) => {
      if (patch.errorMessage !== undefined) setBrainError(patch.errorMessage);
      setSignals((prev) => ({
        ...prev,
        ...(patch.isThinking !== undefined ? { isThinking: patch.isThinking } : {}),
        ...(patch.isSearching !== undefined ? { isSearching: patch.isSearching } : {}),
        ...(patch.detail !== undefined ? { detail: patch.detail } : {}),
      }));
    },
    []
  );

  const beginExecution = useCallback((id: string, detail?: string) => {
    executionsRef.current.set(id, detail || "Executing approved action.");
    setSignals((prev) => ({
      ...prev,
      executingCount: executionsRef.current.size,
      detail: detail || prev.detail,
    }));
  }, []);

  const endExecution = useCallback((id: string) => {
    executionsRef.current.delete(id);
    const remainingDetail = [...executionsRef.current.values()][0];
    setSignals((prev) => ({
      ...prev,
      executingCount: executionsRef.current.size,
      detail: remainingDetail,
    }));
  }, []);

  const clearError = useCallback(() => {
    setBrainError(null);
    setVoiceError(null);
  }, []);

  useEffect(() => {
    const onExecution = (event: Event) => {
      const detail = (
        event as CustomEvent<{ id?: string; busy?: boolean; label?: string }>
      ).detail;
      if (!detail?.id) return;
      if (detail.busy) beginExecution(detail.id, detail.label);
      else endExecution(detail.id);
    };
    window.addEventListener("jarvis-execution", onExecution);
    return () => window.removeEventListener("jarvis-execution", onExecution);
  }, [beginExecution, endExecution]);

  const value = useMemo<JarvisStateContextValue>(
    () => ({
      snapshot,
      audioLevel,
      history,
      setVoiceSignals,
      setBrainState,
      beginExecution,
      endExecution,
      clearError,
    }),
    [
      snapshot,
      audioLevel,
      history,
      setVoiceSignals,
      setBrainState,
      beginExecution,
      endExecution,
      clearError,
    ]
  );

  return (
    <JarvisStateContext.Provider value={value}>
      {children}
    </JarvisStateContext.Provider>
  );
}

export function useJarvisState() {
  const ctx = useContext(JarvisStateContext);
  if (!ctx) {
    throw new Error("useJarvisState must be used inside JarvisStateProvider.");
  }
  return ctx;
}
