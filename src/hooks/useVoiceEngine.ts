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
  useBrowserVoice?: boolean;
}

export function useVoiceEngine({
  lang,
  wakeWordEnabled,
  onCommand,
  paused = false,
  useBrowserVoice = false,
}: UseVoiceEngineOptions) {
  const speechSupported = useSyncExternalStore(
    () => () => {},
    () => Boolean(getSpeechRecognitionCtor()),
    () => false
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const generationRef = useRef(0);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<"off" | "wake" | "direct">("off");
  const wakeActiveWindowUntilRef = useRef<number>(0);
  const isSpeakingRef = useRef(false);
  const pausedRef = useRef(paused);
  const wakeWordEnabledRef = useRef(wakeWordEnabled);
  const onCommandRef = useRef(onCommand);
  const startRecognitionRef = useRef<(mode: "wake" | "direct") => void>(() => {});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speechGenerationRef = useRef(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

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
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const old = recognitionRef.current;
    recognitionRef.current = null;
    if (old) {
      old.onresult = null;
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
    detachAndAbortCurrent();
    setIsListening(false);
    setInterimTranscript("");
  }, [detachAndAbortCurrent]);

  const startRecognition = useCallback(
    (mode: "wake" | "direct") => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor || pausedRef.current || isSpeakingRef.current) return;

      const myGen = ++generationRef.current;
      detachAndAbortCurrent();

      const rec = new Ctor();
      rec.continuous = mode === "wake";
      rec.interimResults = true;
      rec.lang = lang;
      modeRef.current = mode;

      if (mode === "direct") {
        setIsListening(true);
      } else {
        setIsListening(wakeActiveWindowUntilRef.current > Date.now());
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
          setInterimTranscript(interim || finalText.trim());
          if (finalText.trim()) {
            const cleaned = finalText.trim();
            setInterimTranscript("");
            setIsListening(false);
            detachAndAbortCurrent();
            modeRef.current = wakeWordEnabledRef.current ? "wake" : "off";
            onCommandRef.current(cleaned);
          }
          return;
        }

        // Wake phrase mode ("Hey Jarvis")
        const combined = (finalText || interim).trim();
        const wakeRegex = /\b(?:hey|hay|hi|ok|okay|yo|a|he)?\s*jarvis[h]?\b[,:\s]*/i;
        const match = combined.match(wakeRegex);

        if (match) {
          wakeActiveWindowUntilRef.current = Date.now() + 9000;
          setIsListening(true);
          const afterWake = combined
            .slice((match.index || 0) + match[0].length)
            .trim();
          setInterimTranscript(afterWake || "Listening, Boss...");

          if (finalText.trim() && afterWake.length > 1) {
            setInterimTranscript("");
            setIsListening(false);
            wakeActiveWindowUntilRef.current = 0;
            onCommandRef.current(afterWake);
          }
        } else if (
          wakeActiveWindowUntilRef.current > Date.now() &&
          finalText.trim()
        ) {
          setInterimTranscript("");
          setIsListening(false);
          wakeActiveWindowUntilRef.current = 0;
          onCommandRef.current(finalText.trim());
        } else if (wakeActiveWindowUntilRef.current > Date.now() && interim) {
          setInterimTranscript(interim);
        } else if (wakeActiveWindowUntilRef.current <= Date.now()) {
          setIsListening(false);
          setInterimTranscript("");
        }
      };

      rec.onerror = (ev) => {
        if (myGen !== generationRef.current) return;
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setVoiceError(
            "Microphone permission denied. Please allow mic access in your browser."
          );
          modeRef.current = "off";
          setIsListening(false);
        } else if (ev.error !== "no-speech" && ev.error !== "aborted") {
          setVoiceError(`Voice recognition error: ${ev.error}`);
        }
      };

      rec.onend = () => {
        if (myGen !== generationRef.current) return;

        if (mode === "direct") {
          setIsListening(false);
          if (
            wakeWordEnabledRef.current &&
            !pausedRef.current &&
            !isSpeakingRef.current
          ) {
            restartTimerRef.current = setTimeout(() => {
              if (myGen === generationRef.current) {
                startRecognitionRef.current("wake");
              }
            }, 300);
          } else {
            modeRef.current = "off";
          }
          return;
        }

        if (
          mode === "wake" &&
          wakeWordEnabledRef.current &&
          !pausedRef.current &&
          !isSpeakingRef.current
        ) {
          restartTimerRef.current = setTimeout(() => {
            if (myGen === generationRef.current) {
              startRecognitionRef.current("wake");
            }
          }, 350);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        setVoiceError(null);
      } catch {
        // Browser may still be releasing previous mic handle; retry once
        restartTimerRef.current = setTimeout(() => {
          if (myGen === generationRef.current && !pausedRef.current && !isSpeakingRef.current) {
            try {
              rec.start();
              setVoiceError(null);
            } catch {
              // Give up quietly if still blocked
            }
          }
        }, 350);
      }
    },
    [detachAndAbortCurrent, lang]
  );

  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  useEffect(() => {
    if (paused || isSpeaking) {
      const t = setTimeout(() => stopRecognition(), 0);
      return () => clearTimeout(t);
    }

    if (wakeWordEnabled) {
      const t = setTimeout(() => {
        if (!pausedRef.current && !isSpeakingRef.current) {
          startRecognition("wake");
        }
      }, 80);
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
    wakeWordEnabled,
    paused,
    isSpeaking,
    startRecognition,
    stopRecognition,
    detachAndAbortCurrent,
  ]);

  const startDirectListening = useCallback(() => {
    setVoiceError(null);
    stopSpeaking();
    if (isListening && modeRef.current === "direct") {
      stopRecognition();
      if (wakeWordEnabled) {
        setTimeout(() => startRecognition("wake"), 200);
      }
      return;
    }
    startRecognition("direct");
  }, [
    isListening,
    startRecognition,
    stopRecognition,
    stopSpeaking,
    wakeWordEnabled,
  ]);

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = 1.03;
      utter.pitch = 0.92;
      utter.onstart = () => {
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
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        stopMeter();
      };
      utter.onerror = () => {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        stopMeter();
      };
      window.speechSynthesis.speak(utter);
    },
    [lang, stopMeter]
  );

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      stopSpeaking();
      stopRecognition();

      const speechGeneration = speechGenerationRef.current;
      if (useBrowserVoice) {
        speakWithBrowserFallback(clean);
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
          if (data.code === "ELEVENLABS_UNCONFIGURED") {
            speakWithBrowserFallback(clean);
            return;
          }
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

        // Wire Web Audio API AnalyserNode so Jarvis Core reacts dynamically to audio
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
          // Fallback animated pulse if AudioContext restricted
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
        };
        audio.onerror = () => {
          URL.revokeObjectURL(audioUrl);
          if (speechGeneration !== speechGenerationRef.current) return;
          audioUrlRef.current = null;
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          stopMeter();
        };

        if (speechGeneration !== speechGenerationRef.current) return;
        await audio.play();
      } catch {
        if (speechGeneration === speechGenerationRef.current) {
          speakWithBrowserFallback(clean);
        }
      }
    },
    [speakWithBrowserFallback, stopMeter, stopRecognition, stopSpeaking, useBrowserVoice]
  );

  return {
    speechSupported,
    isListening,
    isSpeaking,
    interimTranscript,
    audioLevel,
    voiceError,
    startDirectListening,
    stopSpeaking,
    speak,
  };
}
