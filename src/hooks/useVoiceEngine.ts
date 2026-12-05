"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onstart: (() => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export interface UseVoiceEngineOptions {
  lang: string;
  wakeWordEnabled: boolean;
  onCommand: (transcript: string) => void;
  paused?: boolean; // e.g., when Meeting Mode owns the microphone
  blockedReason?: string;
  useBrowserVoice?: boolean;
  conversationEnabled?: boolean;
  rate?: number;
  pitch?: number;
  preferredVoiceName?: string;
  bargeInEnabled?: boolean;
}

export function useVoiceEngine({
  lang,
  wakeWordEnabled,
  onCommand,
  paused = false,
  blockedReason = "Voice is paused. Close other modes and try again.",
  useBrowserVoice = false,
  conversationEnabled = false,
  rate = 1.06,
  pitch = 0.85,
  preferredVoiceName = "",
  bargeInEnabled = true,
}: UseVoiceEngineOptions) {
  const speechSupported = useSyncExternalStore(
    () => () => {},
    () => Boolean(getSpeechRecognitionCtor()),
    () => false
  );
  // Keep indices 0..6 stable for deterministic hook & test order.
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isWakeReady, setIsWakeReady] = useState(false);
  const [followUpOpen, setFollowUpOpen] = useState(false);

  const [availableVoices, setAvailableVoices] = useState<string[]>([]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const generationRef = useRef(0);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<"off" | "wake" | "direct">("off");
  const wakeActiveWindowUntilRef = useRef<number>(0);
  const wakeAcknowledgedRef = useRef(false);
  const permissionBlockedRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const pausedRef = useRef(paused);
  const blockedReasonRef = useRef(blockedReason);
  const wakeWordEnabledRef = useRef(wakeWordEnabled);
  const onCommandRef = useRef(onCommand);
  const startRecognitionRef = useRef<(mode: "wake" | "direct") => void>(() => {});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number | null>(null);
  const speechGenerationRef = useRef(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const followUpUntilRef = useRef(0);
  const followUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conversationRef = useRef(conversationEnabled);
  const pendingSpeechRef = useRef("");
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    conversationRef.current = conversationEnabled;
    if (!conversationEnabled) followUpUntilRef.current = 0;
    if (!conversationEnabled) queueMicrotask(() => setFollowUpOpen(false));
  }, [conversationEnabled]);

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      micStreamRef.current = null;
    }
  }, []);

  const startMicMeter = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      micStreamRef.current
    ) {
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!micStreamRef.current) return;
        analyser.getByteFrequencyData(dataArr);
        let sum = 0;
        for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
        const level = Math.min(1, (sum / (dataArr.length * 255)) * 2.8);
        if (!isSpeakingRef.current) setAudioLevel(level);
        micRafRef.current = requestAnimationFrame(tick);
      };
      micRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Optional visual meter; SpeechRecognition continues cleanly without it.
    }
  }, []);

  const endConversation = useCallback(() => {
    setFollowUpOpen(false);
    if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
    pendingSpeechRef.current = "";
    followUpUntilRef.current = 0;
    if (followUpTimerRef.current) clearTimeout(followUpTimerRef.current);
  }, []);

  const armFollowUp = useCallback(() => {
    if (!conversationRef.current) return;
    setFollowUpOpen(true);
    followUpUntilRef.current = Date.now() + 20_000;
    if (followUpTimerRef.current) clearTimeout(followUpTimerRef.current);
    followUpTimerRef.current = setTimeout(() => {
      followUpUntilRef.current = 0;
      setFollowUpOpen(false);
      setIsListening(false);
      setInterimTranscript("");
    }, 20_000);
  }, []);

  useEffect(() => {
    const loadCatalog = () => {
      try {
        const list = window.speechSynthesis?.getVoices() || [];
        if (list.length) {
          setAvailableVoices(list.map((v) => v.name));
        }
      } catch {}
    };
    loadCatalog();
    if (typeof window !== "undefined" && window.speechSynthesis && "onvoiceschanged" in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = loadCatalog;
    }
  }, []);

  const prepareVoice = useCallback(() => {
    permissionBlockedRef.current = false;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new window.AudioContext();
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume().catch(() => {});
      }
      window.speechSynthesis?.getVoices();
    } catch {
      /* Recognition and typed chat still work without Web Audio. */
    }
  }, []);

  const acknowledgeWake = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state !== "running") return;
    try {
      const tone = ctx.createOscillator();
      const volume = ctx.createGain();
      tone.frequency.value = 880;
      volume.gain.setValueAtTime(0, ctx.currentTime);
      volume.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.008);
      volume.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
      tone.connect(volume);
      volume.connect(ctx.destination);
      tone.onended = () => {
        tone.disconnect();
        volume.disconnect();
      };
      tone.start();
      tone.stop(ctx.currentTime + 0.08);
    } catch {
      /* Visual acknowledgement remains available. */
    }
  }, []);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    pausedRef.current = paused;
    blockedReasonRef.current = blockedReason;
  }, [paused, blockedReason]);

  useEffect(() => {
    wakeWordEnabledRef.current = wakeWordEnabled;
  }, [wakeWordEnabled]);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    speechGenerationRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    stopMeter();
  }, [stopMeter]);

  const detachAndAbortCurrent = useCallback(() => {
    if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
    pendingSpeechRef.current = "";
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const old = recognitionRef.current;
    recognitionRef.current = null;
    if (old) {
      old.onresult = null;
      old.onstart = null;
      old.onerror = null;
      old.onend = null;
      try {
        old.abort();
      } catch {
        // Ignore
      }
    }
  }, []);

  const stopRecognition = useCallback(() => {
    generationRef.current += 1;
    modeRef.current = "off";
    wakeActiveWindowUntilRef.current = 0;
    wakeAcknowledgedRef.current = false;
    detachAndAbortCurrent();
    stopMicMeter();
    setIsListening(false);
    setIsWakeReady(false);
    setInterimTranscript("");
  }, [detachAndAbortCurrent, stopMicMeter]);

  const startRecognition = useCallback(
    (mode: "wake" | "direct") => {
      const Ctor = getSpeechRecognitionCtor();
      if (
        !Ctor ||
        document.visibilityState === "hidden" ||
        pausedRef.current ||
        isSpeakingRef.current ||
        permissionBlockedRef.current
      ) {
        return;
      }

      const myGen = ++generationRef.current;
      detachAndAbortCurrent();

      const rec = new Ctor();
      rec.continuous = mode === "wake" || conversationRef.current;
      rec.interimResults = true;
      rec.lang = lang;
      modeRef.current = mode;
      setIsWakeReady(false);
      rec.onstart = () => {
        if (myGen === generationRef.current) setIsWakeReady(mode === "wake");
      };

      const dispatchCommand = (command: string) => {
        if (
          /^(?:stop listening|end conversation|go to sleep|that's all|bas|chup ho jao)[.!]?$/i.test(
            command.trim()
          )
        ) {
          endConversation();
          stopRecognition();
          if (wakeWordEnabledRef.current) {
            restartTimerRef.current = setTimeout(
              () => startRecognitionRef.current("wake"),
              120
            );
          }
          return;
        }
        generationRef.current += 1;
        detachAndAbortCurrent();
        stopMicMeter();
        wakeActiveWindowUntilRef.current = 0;
        wakeAcknowledgedRef.current = false;
        setInterimTranscript("");
        setIsListening(false);
        setIsWakeReady(false);
        modeRef.current = "off";
        onCommandRef.current(command);
        armFollowUp();
        if (wakeWordEnabledRef.current || followUpUntilRef.current > Date.now()) {
          restartTimerRef.current = setTimeout(() => {
            if (
              !pausedRef.current &&
              !isSpeakingRef.current &&
              (wakeWordEnabledRef.current || followUpUntilRef.current > Date.now())
            ) {
              startRecognitionRef.current("wake");
            }
          }, 120);
        }
      };

      const collectSpeech = (final: string, interim: string) => {
        armFollowUp();
        if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
        if (final.trim()) {
          pendingSpeechRef.current = `${pendingSpeechRef.current} ${final.trim()}`.trim();
        }
        setInterimTranscript(`${pendingSpeechRef.current} ${interim}`.trim());
        if (pendingSpeechRef.current && !interim.trim()) {
          speechTimerRef.current = setTimeout(() => {
            const command = pendingSpeechRef.current;
            if (myGen === generationRef.current && command) dispatchCommand(command);
          }, 1800);
        }
      };

      if (mode === "direct") {
        setIsListening(true);
        void startMicMeter();
      } else {
        const activeListen =
          wakeActiveWindowUntilRef.current > Date.now() ||
          followUpUntilRef.current > Date.now();
        setIsListening(activeListen);
        if (activeListen) void startMicMeter();
      }

      rec.onresult = (event) => {
        if (myGen !== generationRef.current) return;

        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || "";
          if (res.isFinal) {
            finalText += text + " ";
          } else {
            interim += text;
          }
        }

        if (mode === "direct") {
          if (conversationRef.current) {
            collectSpeech(finalText, interim);
            return;
          }
          setInterimTranscript(interim || finalText.trim());
          if (finalText.trim()) {
            dispatchCommand(finalText.trim());
          }
          return;
        }

        const combined = (finalText || interim).trim();
        const wakeRegex =
          /(?:\b(?:hey|hay|hi|ok|okay|yo)?\s*jarvis[h]?\b|(?:हे|हेय|हाय|ओके)?\s*जार्विस)[,:\s]*/i;
        const match = combined.match(wakeRegex);

        if (!match && conversationRef.current && followUpUntilRef.current > Date.now()) {
          armFollowUp();
          collectSpeech(finalText, interim);
          return;
        }

        if (match) {
          armFollowUp();
          if (
            !wakeAcknowledgedRef.current ||
            wakeActiveWindowUntilRef.current <= Date.now()
          ) {
            acknowledgeWake();
            wakeAcknowledgedRef.current = true;
          }
          wakeActiveWindowUntilRef.current = Date.now() + 9000;
          setIsListening(true);
          void startMicMeter();
          const afterWake = combined
            .slice((match.index || 0) + match[0].length)
            .trim();
          setInterimTranscript(afterWake || "Listening, Boss...");

          if (finalText.trim() && afterWake.length > 1) {
            if (conversationRef.current) collectSpeech(afterWake, "");
            else dispatchCommand(afterWake);
          }
        } else if (
          wakeActiveWindowUntilRef.current > Date.now() &&
          finalText.trim()
        ) {
          if (conversationRef.current) collectSpeech(finalText, "");
          else dispatchCommand(finalText.trim());
        } else if (wakeActiveWindowUntilRef.current > Date.now() && interim) {
          if (conversationRef.current) {
            armFollowUp();
            collectSpeech("", interim);
          } else {
            setInterimTranscript(interim);
          }
        } else if (wakeActiveWindowUntilRef.current <= Date.now()) {
          wakeAcknowledgedRef.current = false;
          setIsListening(false);
          setInterimTranscript("");
        }
      };

      rec.onerror = (ev) => {
        if (myGen !== generationRef.current) return;
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          permissionBlockedRef.current = true;
          setVoiceError(
            "Microphone permission denied. Please allow mic access in your browser."
          );
          modeRef.current = "off";
          setIsListening(false);
          setIsWakeReady(false);
          stopMicMeter();
        } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
          setVoiceError(`Voice recognition error: ${ev.error}`);
        }
      };

      rec.onend = () => {
        if (myGen !== generationRef.current || modeRef.current === "off") return;
        setIsWakeReady(false);
        if (conversationRef.current && pendingSpeechRef.current) return;

        if (mode === "direct") {
          setIsListening(false);
          stopMicMeter();
          if (
            (wakeWordEnabledRef.current || followUpUntilRef.current > Date.now()) &&
            !pausedRef.current &&
            !isSpeakingRef.current
          ) {
            restartTimerRef.current = setTimeout(() => {
              if (myGen === generationRef.current) {
                startRecognitionRef.current("wake");
              }
            }, 120);
          } else {
            modeRef.current = "off";
          }
          return;
        }

        if (
          mode === "wake" &&
          (wakeWordEnabledRef.current || followUpUntilRef.current > Date.now()) &&
          !pausedRef.current &&
          !isSpeakingRef.current
        ) {
          restartTimerRef.current = setTimeout(() => {
            if (myGen === generationRef.current) {
              startRecognitionRef.current("wake");
            }
          }, 120);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        setVoiceError(null);
      } catch {
        restartTimerRef.current = setTimeout(() => {
          if (
            myGen === generationRef.current &&
            !pausedRef.current &&
            !isSpeakingRef.current
          ) {
            try {
              rec.start();
              setVoiceError(null);
            } catch {
              setVoiceError(
                "Microphone could not start. Allow microphone access in your browser settings, then tap the microphone again."
              );
              modeRef.current = "off";
              setIsListening(false);
              setIsWakeReady(false);
              stopMicMeter();
            }
          }
        }, 180);
      }
    },
    [
      acknowledgeWake,
      armFollowUp,
      endConversation,
      detachAndAbortCurrent,
      lang,
      startMicMeter,
      stopMicMeter,
      stopRecognition,
    ]
  );

  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  const shouldWakeListen = wakeWordEnabled || (conversationEnabled && followUpOpen);
  useEffect(() => {
    if (paused || isSpeaking) {
      const t = setTimeout(() => stopRecognition(), 0);
      return () => clearTimeout(t);
    }

    if (shouldWakeListen) {
      const t = setTimeout(() => {
        if (
          !pausedRef.current &&
          !isSpeakingRef.current &&
          modeRef.current !== "direct"
        ) {
          startRecognition("wake");
        }
      }, 20);
      return () => {
        clearTimeout(t);
        generationRef.current += 1;
        modeRef.current = "off";
        detachAndAbortCurrent();
      };
    }

    const t = setTimeout(() => {
      if (modeRef.current === "wake") {
        stopRecognition();
      }
    }, 0);
    return () => clearTimeout(t);
  }, [
    shouldWakeListen,
    paused,
    isSpeaking,
    startRecognition,
    stopRecognition,
    detachAndAbortCurrent,
  ]);

  const startDirectListening = useCallback(() => {
    if (pausedRef.current) {
      setVoiceError(blockedReasonRef.current);
      return;
    }
    setVoiceError(null);
    permissionBlockedRef.current = false;
    prepareVoice();
    // Voice interruption (barge-in): tapping mic while Jarvis speaks stops speech and listens immediately.
    if (isSpeakingRef.current && bargeInEnabled) {
      stopSpeaking();
      startRecognition("direct");
      return;
    }
    stopSpeaking();
    if (isListening) {
      endConversation();
      stopRecognition();
      if (wakeWordEnabled) {
        setTimeout(() => startRecognition("wake"), 120);
      }
      return;
    }
    startRecognition("direct");
  }, [
    bargeInEnabled,
    isListening,
    startRecognition,
    stopRecognition,
    stopSpeaking,
    wakeWordEnabled,
    prepareVoice,
    endConversation,
  ]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === "hidden") {
        endConversation();
        stopRecognition();
        return;
      }
      if (
        wakeWordEnabledRef.current &&
        !pausedRef.current &&
        !isSpeakingRef.current &&
        !permissionBlockedRef.current &&
        !recognitionRef.current
      ) {
        startRecognitionRef.current("wake");
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [endConversation, stopRecognition]);

  useEffect(
    () => () => {
      generationRef.current += 1;
      modeRef.current = "off";
      detachAndAbortCurrent();
      stopMicMeter();
      speechGenerationRef.current += 1;
      ttsAbortRef.current?.abort();
      if (followUpTimerRef.current) clearTimeout(followUpTimerRef.current);
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.speechSynthesis?.cancel();
      void audioCtxRef.current?.close().catch(() => {});
    },
    [detachAndAbortCurrent, stopMicMeter]
  );

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      const voices = window.speechSynthesis.getVoices();
      const language = lang.split("-")[0].toLowerCase();
      const matchesLanguage = (voice: SpeechSynthesisVoice) =>
        voice.lang.toLowerCase().split(/[-_]/)[0] === language;
      const maleName =
        /\b(male|george|david|daniel|ryan|mark|ravi|prabhat|rishi|aaron|alex|thomas)\b/i;
      const candidates = voices.filter(matchesLanguage);
      const preferred = preferredVoiceName
        ? voices.find((v) => v.name === preferredVoiceName)
        : undefined;
      const voice =
        preferred ||
        candidates.find((v) => v.localService && maleName.test(v.name)) ||
        candidates.find(
          (v) => v.localService && v.lang.toLowerCase() === lang.toLowerCase()
        ) ||
        candidates.find((v) => v.localService) ||
        candidates.find((v) => maleName.test(v.name)) ||
        candidates[0];
      if (voice) utter.voice = voice;
      const speechGeneration = speechGenerationRef.current;
      utter.rate = Math.min(1.5, Math.max(0.75, rate));
      utter.pitch = Math.min(1.4, Math.max(0.6, pitch));
      utter.onstart = () => {
        if (speechGeneration !== speechGenerationRef.current) return;
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        let tick = 0;
        const pulse = () => {
          tick += 0.16;
          setAudioLevel(0.25 + Math.abs(Math.sin(tick)) * 0.45);
          if (isSpeakingRef.current) {
            rafRef.current = requestAnimationFrame(pulse);
          }
        };
        rafRef.current = requestAnimationFrame(pulse);
      };
      utter.onend = () => {
        if (speechGeneration !== speechGenerationRef.current) return;
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        stopMeter();
        armFollowUp();
      };
      utter.onerror = () => {
        if (speechGeneration !== speechGenerationRef.current) return;
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        stopMeter();
      };
      isSpeakingRef.current = true;
      setIsSpeaking(true);
      window.speechSynthesis.speak(utter);
    },
    [armFollowUp, lang, pitch, preferredVoiceName, rate, stopMeter]
  );

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      stopSpeaking();
      stopRecognition();
      setVoiceError(null);

      const speechGeneration = speechGenerationRef.current;
      if (useBrowserVoice) {
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
          setVoiceError(
            "Device speech is unavailable in this browser. Try Chrome, Edge or Safari."
          );
          return;
        }
        try {
          speakWithBrowserFallback(clean);
        } catch {
          stopSpeaking();
          setVoiceError(
            "Device speech could not start. Tap the microphone once and try replay."
          );
        }
        return;
      }
      const abort = new AbortController();
      ttsAbortRef.current = abort;

      isSpeakingRef.current = true;
      setIsSpeaking(true);

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean }),
          signal: abort.signal,
        });
        if (speechGeneration !== speechGenerationRef.current) return;

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            code?: string;
            error?: string;
          };
          throw new Error(data.error || "TTS failed");
        }

        let audioUrl: string;
        const canStreamMse =
          typeof MediaSource !== "undefined" &&
          MediaSource.isTypeSupported("audio/mpeg") &&
          Boolean(res.body);

        const audio = new Audio();
        audioRef.current = audio;

        if (canStreamMse && res.body) {
          const mediaSource = new MediaSource();
          audioUrl = URL.createObjectURL(mediaSource);
          audio.src = audioUrl;

          const reader = res.body.getReader();
          mediaSource.addEventListener("sourceopen", async () => {
            try {
              const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
              const appendChunk = (chunk: Uint8Array) =>
                new Promise<void>((resolve, reject) => {
                  const onEnd = () => {
                    sourceBuffer.removeEventListener("updateend", onEnd);
                    sourceBuffer.removeEventListener("error", onErr);
                    resolve();
                  };
                  const onErr = () => {
                    sourceBuffer.removeEventListener("updateend", onEnd);
                    sourceBuffer.removeEventListener("error", onErr);
                    reject(new Error("SourceBuffer append failed"));
                  };
                  sourceBuffer.addEventListener("updateend", onEnd);
                  sourceBuffer.addEventListener("error", onErr);
                  const copy = new Uint8Array(chunk.byteLength);
                  copy.set(chunk);
                  sourceBuffer.appendBuffer(copy.buffer);
                });

              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                  await appendChunk(value);
                }
              }
              if (mediaSource.readyState === "open") {
                mediaSource.endOfStream();
              }
            } catch {
              try {
                if (mediaSource.readyState === "open") {
                  mediaSource.endOfStream();
                }
              } catch {
                // Ignore
              }
            }
          });
        } else {
          const blob = await res.blob();
          if (speechGeneration !== speechGenerationRef.current) return;
          audioUrl = URL.createObjectURL(blob);
          audio.src = audioUrl;
        }
        audioUrlRef.current = audioUrl;

        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioCtx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === "suspended") {
            await ctx.resume();
          }
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          analyser.connect(ctx.destination);

          const dataArr = new Uint8Array(analyser.frequencyBinCount);
          const updateMeter = () => {
            analyser.getByteFrequencyData(dataArr);
            let sum = 0;
            for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
            const avg = sum / (dataArr.length * 255);
            setAudioLevel(Math.min(1, avg * 2.4));
            if (isSpeakingRef.current) {
              rafRef.current = requestAnimationFrame(updateMeter);
            }
          };
          rafRef.current = requestAnimationFrame(updateMeter);
        } catch {
          let tick = 0;
          const pulse = () => {
            tick += 0.18;
            setAudioLevel(0.25 + Math.abs(Math.sin(tick)) * 0.5);
            if (isSpeakingRef.current) {
              rafRef.current = requestAnimationFrame(pulse);
            }
          };
          rafRef.current = requestAnimationFrame(pulse);
        }

        audio.onended = () => {
          URL.revokeObjectURL(audioUrl);
          if (speechGeneration !== speechGenerationRef.current) return;
          audioUrlRef.current = null;
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
          armFollowUp();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(audioUrl);
          if (speechGeneration !== speechGenerationRef.current) return;
          audioUrlRef.current = null;
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
          setVoiceError(
            "Your provided voice could not play. Tap replay to try again."
          );
        };

        if (speechGeneration !== speechGenerationRef.current) return;
        await audio.play();
      } catch (err) {
        if (speechGeneration === speechGenerationRef.current) {
          stopSpeaking();
          setVoiceError(
            err instanceof Error
              ? err.message
              : "Your provided voice is unavailable. Please try again."
          );
        }
      }
    },
    [armFollowUp, speakWithBrowserFallback, stopMeter, stopRecognition, stopSpeaking, useBrowserVoice]
  );

  return {
    speechSupported,
    isListening,
    isWakeReady,
    isSpeaking,
    interimTranscript,
    audioLevel,
    voiceError,
    availableVoices,
    startDirectListening,
    prepareVoice,
    stopSpeaking,
    speak,
    armFollowUp,
    endConversation,
  };
}
