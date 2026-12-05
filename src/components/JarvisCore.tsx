"use client";

import { useEffect, useRef } from "react";

export type CoreState =
  | "idle"
  | "armed"
  | "listening"
  | "thinking"
  | "speaking"
  | "searching"
  | "executing"
  | "error";

const LABELS: Record<CoreState, string> = {
  idle: "STANDBY",
  armed: "WAKE READY · HEY JARVIS",
  listening: "LISTENING · SPEAK NATURALLY",
  thinking: "NEURAL PROCESSING",
  speaking: "VOICE TRANSMISSION",
  searching: "SEARCHING LIVE SOURCES",
  executing: "EXECUTING APPROVED ACTION",
  error: "ATTENTION REQUIRED",
};

type Point = [number, number, number];

const sphere = (latitude: number, longitude: number, radius: number): Point => [
  radius * Math.cos(latitude) * Math.cos(longitude),
  radius * Math.sin(latitude),
  radius * Math.cos(latitude) * Math.sin(longitude),
];

export function JarvisCore({
  state,
  audioLevel,
  detail,
  onClick,
}: {
  state: CoreState;
  audioLevel: number;
  detail?: string;
  onClick?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef({ state, audioLevel });

  useEffect(() => {
    current.current = { state, audioLevel };
  }, [state, audioLevel]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d", { alpha: true });
    if (!context) return;
    const ctx = context;

    let frame = 0;
    let width = 420;
    let last = 0;
    let phase = 0;
    let disposed = false;
    let primary = "#0088ff";
    let secondary = "#00f0ff";

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = window.matchMedia("(max-width: 640px)");

    const parseHex = (hex: string): [number, number, number] => {
      const clean = hex.replace("#", "").trim();
      const full =
        clean.length === 3
          ? clean
              .split("")
              .map((c) => c + c)
              .join("")
          : clean;
      const n = parseInt(full, 16);
      if (!Number.isFinite(n)) return [0, 136, 255];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };

    const color = (hex: string, alpha: number) => {
      const [r, g, b] = parseHex(hex);
      const a = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0.5));
      return `rgba(${r},${g},${b},${a.toFixed(3)})`;
    };

    const theme = () => {
      const styles = getComputedStyle(document.documentElement);
      primary = styles.getPropertyValue("--jarvis-primary").trim() || primary;
      secondary = styles.getPropertyValue("--jarvis-secondary").trim() || secondary;
    };
    theme();

    const mutation = new MutationObserver(theme);
    mutation.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-jarvis-theme"],
    });

    const resize = () => {
      width = element.getBoundingClientRect().width || 420;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = Math.round(width * ratio);
      element.height = Math.round(width * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();

    const project = (p: Point, rotation: number) => {
      const c = Math.cos(rotation);
      const s = Math.sin(rotation);
      const x = p[0] * c + p[2] * s;
      const z = -p[0] * s + p[2] * c;
      const y = p[1] * 0.93 - z * 0.36;
      const depth = p[1] * 0.36 + z * 0.93;
      const perspective = 3.6 / (3.6 - depth);
      return { x: x * perspective, y: y * perspective, z: depth };
    };

    const draw = (stamp: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(draw);
      if (
        document.visibilityState === "hidden" ||
        stamp - last < (reduced.matches ? 200 : mobile.matches ? 32 : 16)
      ) {
        return;
      }

      const dt = Math.min(50, Math.max(0, stamp - last)) / 1000;
      last = stamp;

      const { state: mode, audioLevel: rawLevel } = current.current;
      const level = Math.min(1, Math.max(0, Number.isFinite(rawLevel) ? rawLevel : 0));
      const isError = mode === "error";
      const tintPrimary = isError ? "#ef4444" : primary;
      const tintSecondary = isError ? "#fbbf24" : secondary;

      const energy =
        mode === "speaking"
          ? 0.45 + level * 0.55
          : mode === "listening"
            ? 0.65 + level * 0.35
            : mode === "executing"
              ? 0.85
              : mode === "thinking"
                ? 0.6
                : mode === "searching"
                  ? 0.7
                  : isError
                    ? 0.75
                    : 0.28;

      const speed =
        mode === "executing"
          ? 1.25
          : mode === "searching"
            ? 0.95
            : mode === "thinking"
              ? 0.78
              : mode === "speaking"
                ? 0.48
                : mode === "listening"
                  ? 0.42
                  : isError
                    ? 0.14
                    : 0.18;

      if (!reduced.matches) {
        phase += dt * speed;
      }

      const breath = reduced.matches
        ? 1
        : 1 +
          Math.sin(stamp * 0.0018) * (mode === "idle" ? 0.014 : 0.018) +
          (mode === "speaking" || mode === "listening" ? level * 0.05 : 0);

      const radius = width * 0.32 * breath;
      const center = width / 2;

      ctx.clearRect(0, 0, width, width);

      // 1. Deep volumetric halo
      const aura = ctx.createRadialGradient(center, center, 0, center, center, width * 0.49);
      aura.addColorStop(0, color(tintSecondary, 0.12 + energy * 0.1));
      aura.addColorStop(0.35, color(tintPrimary, 0.09 + energy * 0.06));
      aura.addColorStop(0.7, color(tintPrimary, 0.03));
      aura.addColorStop(1, color(tintPrimary, 0));
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, width, width);

      ctx.save();
      ctx.translate(center, center);
      ctx.globalCompositeOperation = "lighter";

      const path = (
        points: Point[],
        tint: string,
        alpha: number,
        thickness = 0.75,
        rotation = phase
      ) => {
        ctx.beginPath();
        let depth = 0;
        points.forEach((point, index) => {
          const p = project(point, rotation);
          depth += p.z;
          if (!index) ctx.moveTo(p.x * radius, p.y * radius);
          else ctx.lineTo(p.x * radius, p.y * radius);
        });
        const light = 0.35 + (depth / points.length + 1) * 0.35;
        ctx.strokeStyle = color(tint, alpha * light);
        ctx.lineWidth = thickness;
        ctx.stroke();
      };

      // 2. Outer Mechanical Calibration Dial (72 ticks + cardinal arcs)
      const dialRadius = radius * 1.38;
      for (let t = 0; t < 72; t++) {
        const ang = (t * Math.PI * 2) / 72 + phase * 0.14;
        const major = t % 6 === 0;
        const inner = dialRadius * (major ? 0.93 : 0.965);
        const outer = dialRadius * (major ? 1.02 : 0.995);
        ctx.strokeStyle = color(
          major ? tintSecondary : tintPrimary,
          major ? 0.52 : 0.22
        );
        ctx.lineWidth = major ? 1.4 : 0.7;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * outer, Math.sin(ang) * outer);
        ctx.stroke();
      }

      // 3. Layered Counter-Rotating Mechanical Stator Rings (Arc Reactor Housing)
      const ringSpecs = [
        { r: 1.29, segments: 12, gap: 0.12, dir: -1, speedMul: 0.45, width: 2.2, tint: tintPrimary, alpha: 0.48 },
        { r: 1.21, segments: 8, gap: 0.18, dir: 1, speedMul: 0.72, width: 3.1, tint: tintSecondary, alpha: 0.42 },
        { r: 1.12, segments: 16, gap: 0.08, dir: -1, speedMul: 1.05, width: 1.4, tint: tintPrimary, alpha: 0.36 },
      ];
      for (const spec of ringSpecs) {
        const segSpan = (Math.PI * 2) / spec.segments;
        for (let s = 0; s < spec.segments; s++) {
          const a0 = s * segSpan + phase * spec.dir * spec.speedMul;
          const a1 = a0 + segSpan * (1 - spec.gap);
          ctx.strokeStyle = color(
            spec.tint,
            spec.alpha + (mode === "thinking" || mode === "executing" ? 0.18 : 0)
          );
          ctx.lineWidth = spec.width;
          ctx.beginPath();
          ctx.arc(0, 0, radius * spec.r, a0, a1);
          ctx.stroke();
        }
      }

      // 4. Audio-Reactive Waveform Ring (Listening / Speaking)
      if (mode === "listening" || mode === "speaking") {
        const bars = 64;
        for (let i = 0; i < bars; i++) {
          const a = (i * Math.PI * 2) / bars + phase * 0.25;
          const wave =
            0.22 +
            energy *
              0.78 *
              Math.abs(Math.sin(i * 0.65 + stamp * 0.008) * Math.cos(i * 0.25 - phase * 3));
          const r0 = radius * 1.05;
          const r1 = r0 + radius * 0.14 * wave;
          ctx.strokeStyle = color(tintSecondary, 0.35 + wave * 0.55);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }
      }

      // 5. Spherical Holographic Lattice (Lat/Lon)
      for (let lat = -7; lat <= 7; lat++) {
        for (let slice = 0; slice < 8; slice++) {
          const points: Point[] = [];
          for (let step = 0; step <= 12; step++) {
            points.push(
              sphere((lat * Math.PI) / 16, (slice * Math.PI) / 4 + (step * Math.PI) / 53, 1)
            );
          }
          path(
            points,
            lat % 2 ? tintPrimary : tintSecondary,
            0.21 + (slice % 3) * 0.05,
            lat % 3 ? 0.65 : 1.15
          );
        }
      }
      for (let lon = 0; lon < 18; lon++) {
        const points: Point[] = [];
        for (let step = 0; step <= 48; step++) {
          points.push(sphere(-Math.PI / 2 + (step * Math.PI) / 48, (lon * Math.PI) / 9, 1));
        }
        path(points, tintPrimary, 0.24);
      }

      // 6. Holographic Circuit Traces & Glowing Nodes
      for (let i = 0; i < 140; i++) {
        const lat = Math.asin(1 - (2 * (i + 0.5)) / 140);
        const lon = i * 2.399963;
        const points = [
          sphere(lat, lon, 1.015),
          sphere(lat, lon + 0.12, 1.015),
          sphere(lat + 0.065, lon + 0.12, 1.015),
          sphere(lat + 0.065, lon + 0.24, 1.015),
        ];
        path(points, i % 4 ? tintPrimary : tintSecondary, 0.36, i % 5 ? 0.7 : 1.3);
        const p = project(points[0], phase);
        const nodePulse =
          mode === "thinking" ? 0.35 + Math.abs(Math.sin(stamp * 0.006 + i)) * 0.65 : 0.2 + Math.max(0, p.z) * 0.65;
        ctx.fillStyle = color(tintSecondary, nodePulse);
        ctx.beginPath();
        ctx.arc(p.x * radius, p.y * radius, i % 7 ? 0.85 : 1.75, 0, Math.PI * 2);
        ctx.fill();
      }

      // 7. Tilted 3D Orbital Gyroscopic Rings
      for (let ring = 0; ring < 5; ring++) {
        const points: Point[] = [];
        const tilt = 0.35 + ring * 0.56;
        for (let step = 0; step <= 110; step++) {
          const a = (step * Math.PI * 1.82) / 110 + phase * (ring % 2 ? -1.2 : 0.85);
          const r = 1.05 + ring * 0.042;
          points.push([
            r * Math.cos(a),
            r * Math.sin(a) * Math.cos(tilt),
            r * Math.sin(a) * Math.sin(tilt),
          ]);
        }
        path(points, ring % 2 ? tintPrimary : tintSecondary, 0.4, ring === 2 ? 1.55 : 0.75, phase * 0.25);
      }

      // 8. Ambient Orbital Particle Field
      for (let i = 0; i < 96; i++) {
        const a = i * 2.399963 + phase * (i % 3 === 0 ? -0.35 : 0.3);
        const distance = radius * (1.24 + (i % 9) * 0.028);
        ctx.fillStyle = color(
          i % 2 ? tintPrimary : tintSecondary,
          0.14 + (Math.sin(stamp * 0.0014 + i) + 1) * 0.18
        );
        ctx.fillRect(Math.cos(a) * distance, Math.sin(a) * distance, 1.5, 1.5);
      }

      // 9. State-Specific Energy Projections (Scan Plane / Radar Sweep / Execution Arc)
      if (mode === "searching") {
        const sweepAngle = phase * 3.2;
        const grad = ctx.createLinearGradient(
          0,
          0,
          Math.cos(sweepAngle) * radius * 1.25,
          Math.sin(sweepAngle) * radius * 1.25
        );
        grad.addColorStop(0, color(tintSecondary, 0.85));
        grad.addColorStop(1, color(tintSecondary, 0));
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(sweepAngle) * radius * 1.25, Math.sin(sweepAngle) * radius * 1.25);
        ctx.stroke();
      }

      if (mode === "listening" || mode === "searching" || mode === "executing") {
        const y = Math.sin(phase * 2.1) * radius * 0.82;
        const span = Math.sqrt(Math.max(0, radius * radius - y * y));
        const scan = ctx.createLinearGradient(-span, y, span, y);
        scan.addColorStop(0, color(tintSecondary, 0));
        scan.addColorStop(0.5, color(tintSecondary, 0.85));
        scan.addColorStop(1, color(tintSecondary, 0));
        ctx.strokeStyle = scan;
        ctx.lineWidth = mode === "executing" ? 3 : 1.2;
        ctx.beginPath();
        ctx.moveTo(-span, y);
        ctx.lineTo(span, y);
        ctx.stroke();
      }

      if (mode === "executing") {
        const startA = phase * 2.4;
        ctx.strokeStyle = color(tintSecondary, 0.9);
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, radius * 1.35, startA, startA + Math.PI * 0.65);
        ctx.stroke();
      }

      // 10. Inner Stark Palladian Reactor Core (Glow + Geometric Iris + Triangular Matrix)
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.42);
      core.addColorStop(0, color(tintSecondary, isError ? 0.65 + Math.abs(Math.sin(stamp * 0.008)) * 0.35 : 0.92));
      core.addColorStop(0.16, color(tintSecondary, 0.56));
      core.addColorStop(0.52, color(tintPrimary, 0.16));
      core.addColorStop(1, color(tintPrimary, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Inner triangular Stark core ring
      ctx.strokeStyle = color(tintSecondary, 0.68);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let v = 0; v < 3; v++) {
        const a = (v * Math.PI * 2) / 3 - Math.PI / 2 + phase * 0.5;
        const rTri = radius * 0.22;
        if (v === 0) ctx.moveTo(Math.cos(a) * rTri, Math.sin(a) * rTri);
        else ctx.lineTo(Math.cos(a) * rTri, Math.sin(a) * rTri);
      }
      ctx.closePath();
      ctx.stroke();

      for (let ring = 0; ring < 4; ring++) {
        ctx.strokeStyle = color(
          tintSecondary,
          isError ? 0.3 + Math.abs(Math.sin(stamp * 0.006)) * 0.6 : 0.62
        );
        ctx.lineWidth = ring === 1 ? 1.2 : 0.75;
        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          radius * (0.12 + ring * 0.055),
          radius * (0.12 + ring * 0.055) * 0.78,
          phase * (ring % 2 ? -1.1 : 1.1),
          0,
          Math.PI * 1.82
        );
        ctx.stroke();
      }

      ctx.restore();
    };

    frame = requestAnimationFrame(draw);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutation.disconnect();
    };
  }, []);

  return (
    <div className="relative flex w-full flex-col items-center select-none py-2">
      <button
        type="button"
        onClick={onClick}
        className="group relative aspect-square w-full max-w-[510px] cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-cyan-300"
        aria-label={`Jarvis holographic core: ${LABELS[state]}. Tap to speak.`}
      >
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
        <span className="pointer-events-none absolute inset-x-0 top-[49%] text-center font-mono text-[8px] tracking-[.45em] text-cyan-100/75">
          J.A.R.V.I.S.
        </span>
        <span className="pointer-events-none absolute bottom-[4%] inset-x-0 text-center font-mono text-[8px] tracking-[.35em] text-sky-300/70">
          ARC REACTOR · NEURAL OS
        </span>
      </button>
      <p
        role="status"
        className={`rounded-full border px-4 py-2 text-center font-mono text-[10px] tracking-[.15em] transition-colors ${
          state === "error"
            ? "border-red-400/60 bg-red-950/50 text-amber-200"
            : "border-sky-500/30 bg-[var(--surface-panel)] text-cyan-200"
        }`}
      >
        {LABELS[state]}
      </p>
      {detail && (
        <p className="mt-1.5 max-w-xs truncate text-center text-[11px] text-sky-300/80">
          {detail}
        </p>
      )}
    </div>
  );
}
