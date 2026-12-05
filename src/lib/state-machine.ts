export type JarvisSystemState =
  | "STANDBY"
  | "WAKE_READY"
  | "LISTENING"
  | "THINKING"
  | "SEARCHING"
  | "EXECUTING"
  | "SPEAKING"
  | "ERROR";

export type CoreState =
  | "idle"
  | "armed"
  | "listening"
  | "thinking"
  | "speaking"
  | "searching"
  | "executing"
  | "error";

export interface StateSignals {
  executingCount: number;
  isSpeaking: boolean;
  isSearching: boolean;
  isThinking: boolean;
  isListening: boolean;
  isWakeReady: boolean;
  wakeWordEnabled: boolean;
  errorMessage: string | null;
  detail?: string;
}

export interface JarvisMachineSnapshot {
  state: JarvisSystemState;
  coreState: CoreState;
  label: string;
  detail: string;
  updatedAt: string;
}

const STATE_TO_CORE: Record<JarvisSystemState, CoreState> = {
  STANDBY: "idle",
  WAKE_READY: "armed",
  LISTENING: "listening",
  THINKING: "thinking",
  SEARCHING: "searching",
  EXECUTING: "executing",
  SPEAKING: "speaking",
  ERROR: "error",
};

const STATE_LABELS: Record<JarvisSystemState, string> = {
  STANDBY: "STANDBY",
  WAKE_READY: "WAKE READY · HEY JARVIS",
  LISTENING: "LISTENING · SPEAK NATURALLY",
  THINKING: "NEURAL PROCESSING",
  SEARCHING: "SEARCHING LIVE SOURCES",
  EXECUTING: "EXECUTING APPROVED ACTION",
  SPEAKING: "VOICE TRANSMISSION",
  ERROR: "ATTENTION REQUIRED",
};

const STATE_DEFAULT_DETAILS: Record<JarvisSystemState, string> = {
  STANDBY: "Core online in low-power standby.",
  WAKE_READY: "Listening locally for \"Hey Jarvis\" while visible.",
  LISTENING: "Capturing live speech input.",
  THINKING: "Planning tools and synthesizing response.",
  SEARCHING: "Querying live search and verifying sources.",
  EXECUTING: "Running user-approved operation or mission step.",
  SPEAKING: "Delivering voice output.",
  ERROR: "An error interrupted the last operation.",
};

export function toCoreState(state: JarvisSystemState): CoreState {
  return STATE_TO_CORE[state];
}

export function deriveJarvisMachineState(
  signals: StateSignals,
  nowIso = ""
): JarvisMachineSnapshot {
  let state: JarvisSystemState = "STANDBY";
  if (signals.executingCount > 0) state = "EXECUTING";
  else if (signals.isSpeaking) state = "SPEAKING";
  else if (signals.errorMessage) state = "ERROR";
  else if (signals.isSearching) state = "SEARCHING";
  else if (signals.isThinking) state = "THINKING";
  else if (signals.isListening) state = "LISTENING";
  else if (signals.wakeWordEnabled && signals.isWakeReady) state = "WAKE_READY";

  return {
    state,
    coreState: STATE_TO_CORE[state],
    label: STATE_LABELS[state],
    detail:
      (state === "ERROR" && signals.errorMessage) ||
      signals.detail ||
      STATE_DEFAULT_DETAILS[state],
    updatedAt: nowIso,
  };
}
