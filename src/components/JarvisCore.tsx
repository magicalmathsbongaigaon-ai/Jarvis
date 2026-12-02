"use client";

import { useMemo } from "react";

export type CoreState = "idle" | "armed" | "listening" | "thinking" | "speaking";

interface JarvisCoreProps {
  state: CoreState;
  audioLevel: number; // 0 to 1
  onClick?: () => void;
}

export function JarvisCore({ state, audioLevel, onClick }: JarvisCoreProps) {
  const clampedLevel = Math.min(1, Math.max(0, audioLevel));

  const scale = useMemo(() => {
    if (state === "speaking") return 1 + clampedLevel * 0.2;
    if (state === "listening") return 1.07 + clampedLevel * 0.1;
    if (state === "thinking") return 1.03;
    return 1;
  }, [state, clampedLevel]);

  const glowIntensity = useMemo(() => {
    if (state === "speaking") return 0.55 + clampedLevel * 0.45;
    if (state === "listening") return 0.72;
    if (state === "thinking") return 0.65;
    if (state === "armed") return 0.42;
    return 0.3;
  }, [state, clampedLevel]);

  const statusText = {
    idle: "STANDBY",
    armed: 'WAKE READY · "HEY JARVIS"',
    listening: "LISTENING TO BOSS",
    thinking: "PROCESSING NEURAL CORE",
    speaking: "TRANSMITTING VOICE",
  }[state];

  const outerRingClass =
    state === "thinking"
      ? "animate-spin-fast"
      : state === "speaking" || state === "listening"
        ? "animate-spin-slow"
        : "animate-spin-slow";

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-4">
      {/* Ambient radial glow */}
      <div
        className="pointer-events-none absolute h-72 w-72 sm:h-80 sm:w-80 rounded-full blur-3xl transition-all duration-150"
        style={{
          background:
            "radial-gradient(circle, var(--theme-glow-strong) 0%, var(--theme-glow) 42%, transparent 72%)",
          opacity: glowIntensity,
          transform: `scale(${scale * 1.08})`,
        }}
      />

      <button
        type="button"
        onClick={onClick}
        aria-label="Activate Jarvis Core"
        className="relative flex h-44 w-44 sm:h-64 sm:w-64 items-center justify-center rounded-full cursor-pointer focus:outline-none group"
        style={{
          transform: `scale(${scale})`,
          transition: "transform 90ms ease-out",
        }}
      >
        {/* Pulse ripple rings while listening or speaking */}
        {(state === "listening" || state === "speaking") && (
          <>
            <span className="pointer-events-none absolute inset-2 rounded-full border border-cyan-400/50 animate-listen-wave" />
            <span
              className="pointer-events-none absolute inset-6 rounded-full border border-sky-400/40 animate-listen-wave"
              style={{ animationDelay: "0.65s" }}
            />
          </>
        )}

        {/* Outer rotating telemetry ring */}
        <svg
          viewBox="0 0 240 240"
          className={`absolute inset-0 h-full w-full ${outerRingClass}`}
        >
          <defs>
            <linearGradient id="jarvisBlueGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--jarvis-secondary)" />
              <stop offset="50%" stopColor="var(--jarvis-primary)" />
              <stop offset="100%" stopColor="var(--jarvis-primary)" />
            </linearGradient>
          </defs>
          <circle
            cx="120"
            cy="120"
            r="112"
            fill="none"
            stroke="url(#jarvisBlueGrad)"
            strokeWidth="1.5"
            strokeDasharray="24 10 6 10"
            opacity="0.7"
          />
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="var(--jarvis-primary)"
            strokeWidth="2.5"
            strokeDasharray="48 18 12 18"
            opacity="0.85"
          />
        </svg>

        {/* Counter-rotating inner arc reactor ring */}
        <svg
          viewBox="0 0 240 240"
          className="absolute inset-0 h-full w-full animate-spin-reverse"
        >
          <circle
            cx="120"
            cy="120"
            r="84"
            fill="none"
            stroke="var(--jarvis-secondary)"
            strokeWidth="2"
            strokeDasharray="16 14"
            opacity="0.7"
          />
          <circle
            cx="120"
            cy="120"
            r="72"
            fill="none"
            stroke="var(--jarvis-primary)"
            strokeWidth="4"
            strokeDasharray="28 24"
            opacity="0.85"
          />
        </svg>

        {/* Audio-reactive equalizer ring */}
        <div
          className="absolute h-36 w-36 sm:h-40 sm:w-40 rounded-full border-2 border-cyan-300/60 transition-all duration-75"
          style={{
            boxShadow: `0 0 ${24 + clampedLevel * 45}px color-mix(in srgb, var(--jarvis-secondary) ${
              45 + clampedLevel * 50
            }%, transparent), inset 0 0 ${18 + clampedLevel * 30}px var(--theme-glow)`,
          }}
        />

        {/* Central glowing blue orb */}
        <div
          className={`relative flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-full border border-cyan-200/70 bg-gradient-to-br from-cyan-300/35 via-sky-500/45 to-blue-700/70 backdrop-blur-md ${
            state === "idle" || state === "armed" ? "animate-core-pulse" : ""
          }`}
          style={{
            boxShadow: `0 0 ${30 + clampedLevel * 55}px color-mix(in srgb, var(--jarvis-secondary) ${
              60 + clampedLevel * 40
            }%, transparent), inset 0 0 24px var(--theme-glow-strong)`,
          }}
        >
          <div
            className="h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-gradient-to-tr from-sky-400 via-cyan-200 to-white transition-transform duration-75"
            style={{
              transform: `scale(${1 + clampedLevel * 0.35})`,
              boxShadow: "0 0 24px var(--jarvis-secondary), 0 0 48px var(--jarvis-primary)",
            }}
          />
        </div>
      </button>

      {/* Telemetry readout */}
      <div className="mt-3 flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-950/50 px-3.5 py-1 backdrop-blur-md">
        <span
          className={`h-2 w-2 rounded-full ${
            state === "listening"
              ? "bg-cyan-300 shadow-[0_0_10px_var(--jarvis-secondary)] animate-ping"
              : state === "speaking"
                ? "bg-sky-300 shadow-[0_0_10px_var(--jarvis-primary)]"
                : state === "thinking"
                  ? "bg-blue-400 animate-pulse"
                  : state === "armed"
                    ? "bg-cyan-400"
                    : "bg-sky-600"
          }`}
        />
        <span className="font-mono text-[11px] font-semibold tracking-[0.2em] text-cyan-200">
          {statusText}
        </span>
      </div>
    </div>
  );
}
