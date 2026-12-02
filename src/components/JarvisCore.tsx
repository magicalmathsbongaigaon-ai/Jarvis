"use client";

import { useEffect, useRef } from "react";
export type CoreState = "idle" | "armed" | "listening" | "thinking" | "speaking" | "searching" | "executing" | "error";
const LABELS: Record<CoreState, string> = { idle: "STANDBY", armed: "WAKE READY · HEY JARVIS", listening: "LISTENING · TAKE YOUR TIME", thinking: "NEURAL PROCESSING", speaking: "VOICE TRANSMISSION", searching: "SEARCHING LIVE SOURCES", executing: "EXECUTING APPROVED ACTION", error: "ATTENTION REQUIRED" };
type Point = [number, number, number];
const sphere = (latitude: number, longitude: number, radius: number): Point => [radius * Math.cos(latitude) * Math.cos(longitude), radius * Math.sin(latitude), radius * Math.cos(latitude) * Math.sin(longitude)];

export function JarvisCore({ state, audioLevel, onClick }: { state: CoreState; audioLevel: number; onClick?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef({ state, audioLevel });
  useEffect(() => { current.current = { state, audioLevel }; }, [state, audioLevel]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d", { alpha: true });
    if (!context) return;
    const ctx = context;
    let frame = 0, width = 400, last = 0, phase = 0, disposed = false;
    let primary = "#0088ff", secondary = "#00f0ff";
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = window.matchMedia("(max-width: 640px)");
    const color = (hex: string, alpha: number) => { const n = parseInt(hex.replace("#", ""), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, alpha))})`; };
    const theme = () => { const styles = getComputedStyle(document.documentElement); primary = styles.getPropertyValue("--jarvis-primary").trim() || primary; secondary = styles.getPropertyValue("--jarvis-secondary").trim() || secondary; };
    theme();
    const mutation = new MutationObserver(theme); mutation.observe(document.documentElement, { attributes: true, attributeFilter: ["data-jarvis-theme"] });
    const resize = () => { width = element.getBoundingClientRect().width || 400; const ratio = Math.min(window.devicePixelRatio || 1, 2); element.width = Math.round(width * ratio); element.height = Math.round(width * ratio); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); };
    const observer = new ResizeObserver(resize); observer.observe(element); resize();
    const project = (p: Point, rotation: number) => {
      const c = Math.cos(rotation), s = Math.sin(rotation);
      const x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c;
      const y = p[1] * .93 - z * .36, depth = p[1] * .36 + z * .93;
      const perspective = 3.6 / (3.6 - depth);
      return { x: x * perspective, y: y * perspective, z: depth };
    };
    const draw = (stamp: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(draw);
      if (document.visibilityState === "hidden" || stamp - last < (reduced.matches ? 200 : mobile.matches ? 32 : 16)) return;
      const dt = Math.min(50, stamp - last) / 1000; last = stamp;
      const { state: mode, audioLevel: level } = current.current;
      const energy = mode === "speaking" ? .4 + Math.min(1, Math.max(0, level)) : mode === "listening" ? .7 : .25;
      const speed = mode === "thinking" ? .65 : mode === "searching" ? .85 : mode === "executing" ? 1.1 : .18;
      if (!reduced.matches) phase += dt * speed;
      const pulse = reduced.matches ? 1 : 1 + Math.sin(stamp * .0017) * .013 + (mode === "speaking" ? level * .045 : 0);
      const radius = width * .335 * pulse, center = width / 2;
      ctx.clearRect(0, 0, width, width);
      const aura = ctx.createRadialGradient(center, center, 0, center, center, width * .49);
      aura.addColorStop(0, color(primary, .08 + energy * .08)); aura.addColorStop(.6, color(primary, .055)); aura.addColorStop(1, color(primary, 0));
      ctx.fillStyle = aura; ctx.fillRect(0, 0, width, width);
      ctx.save(); ctx.translate(center, center); ctx.globalCompositeOperation = "lighter";
      const path = (points: Point[], tint: string, alpha: number, thickness = .7, rotation = phase) => {
        ctx.beginPath(); let depth = 0;
        points.forEach((point, index) => { const p = project(point, rotation); depth += p.z; if (!index) ctx.moveTo(p.x * radius, p.y * radius); else ctx.lineTo(p.x * radius, p.y * radius); });
        const light = .35 + (depth / points.length + 1) * .35;
        ctx.strokeStyle = color(tint, alpha * light); ctx.lineWidth = thickness; ctx.stroke();
      };
      // Latitude and longitude lines reveal a rotating volume, not a flat orb.
      for (let lat = -7; lat <= 7; lat++) for (let slice = 0; slice < 8; slice++) {
        const points: Point[] = []; for (let step = 0; step <= 12; step++) points.push(sphere(lat * Math.PI / 16, slice * Math.PI / 4 + step * Math.PI / 53, 1));
        path(points, lat % 2 ? primary : secondary, .20 + (slice % 3) * .05, lat % 3 ? .65 : 1.15);
      }
      for (let lon = 0; lon < 18; lon++) { const points: Point[] = []; for (let step = 0; step <= 48; step++) points.push(sphere(-Math.PI / 2 + step * Math.PI / 48, lon * Math.PI / 9, 1)); path(points, primary, .25); }
      // Short angular circuit traces and luminous nodes wrap around the sphere.
      for (let i = 0; i < 140; i++) {
        const lat = Math.asin(1 - 2 * (i + .5) / 140), lon = i * 2.399963;
        const points = [sphere(lat, lon, 1.015), sphere(lat, lon + .12, 1.015), sphere(lat + .065, lon + .12, 1.015), sphere(lat + .065, lon + .24, 1.015)];
        path(points, i % 4 ? primary : secondary, .35, i % 5 ? .7 : 1.3);
        const p = project(points[0], phase); ctx.fillStyle = color(secondary, .2 + Math.max(0, p.z) * .65); ctx.beginPath(); ctx.arc(p.x * radius, p.y * radius, i % 7 ? .8 : 1.6, 0, Math.PI * 2); ctx.fill();
      }
      // Counter-rotating orbital arcs, tilted in three dimensions.
      for (let ring = 0; ring < 5; ring++) {
        const points: Point[] = []; const tilt = .35 + ring * .56;
        for (let step = 0; step <= 110; step++) { const a = step * Math.PI * 1.82 / 110 + phase * (ring % 2 ? -1.2 : .8); const r = 1.06 + ring * .045; points.push([r * Math.cos(a), r * Math.sin(a) * Math.cos(tilt), r * Math.sin(a) * Math.sin(tilt)]); }
        path(points, ring % 2 ? primary : secondary, .38, ring === 2 ? 1.5 : .7, phase * .25);
      }
      for (let i = 0; i < 90; i++) { const a = i * 2.399963 + phase * .3; const distance = radius * (1.25 + (i % 9) * .025); ctx.fillStyle = color(i % 2 ? primary : secondary, .12 + (Math.sin(stamp * .001 + i) + 1) * .16); ctx.fillRect(Math.cos(a) * distance, Math.sin(a) * distance, 1.4, 1.4); }
      if (["listening", "searching", "executing"].includes(mode)) { const y = Math.sin(phase * 2) * radius * .8; const span = Math.sqrt(Math.max(0, radius * radius - y * y)); const scan = ctx.createLinearGradient(-span, y, span, y); scan.addColorStop(0, color(secondary, 0)); scan.addColorStop(.5, color(secondary, .8)); scan.addColorStop(1, color(secondary, 0)); ctx.strokeStyle = scan; ctx.lineWidth = mode === "executing" ? 3 : 1; ctx.beginPath(); ctx.moveTo(-span, y); ctx.lineTo(span, y); ctx.stroke(); }
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * .36); core.addColorStop(0, color(secondary, .85)); core.addColorStop(.12, color(secondary, .5)); core.addColorStop(.5, color(primary, .12)); core.addColorStop(1, color(primary, 0)); ctx.fillStyle = core; ctx.beginPath(); ctx.arc(0, 0, radius * .36, 0, Math.PI * 2); ctx.fill();
      for (let ring = 0; ring < 4; ring++) { ctx.strokeStyle = color(secondary, mode === "error" ? .25 + Math.abs(Math.sin(stamp * .005)) * .5 : .6); ctx.lineWidth = .7; ctx.beginPath(); ctx.ellipse(0, 0, radius * (.12 + ring * .05), radius * (.12 + ring * .05) * .75, phase * (ring % 2 ? -1 : 1), 0, Math.PI * 1.8); ctx.stroke(); }
      ctx.restore();
    };
    frame = requestAnimationFrame(draw);
    return () => { disposed = true; cancelAnimationFrame(frame); observer.disconnect(); mutation.disconnect(); };
  }, []);
  return <div className="relative flex w-full flex-col items-center select-none py-2">
    <button type="button" onClick={onClick} className="group relative aspect-square w-full max-w-[510px] cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-cyan-300" aria-label={`Jarvis holographic core: ${LABELS[state]}. Tap to speak.`}>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      <span className="pointer-events-none absolute inset-x-0 top-[49%] text-center font-mono text-[7px] tracking-[.45em] text-cyan-100/65">J.A.R.V.I.S.</span>
      <span className="pointer-events-none absolute bottom-[5%] inset-x-0 text-center font-mono text-[8px] tracking-[.35em] text-sky-300/65">PERSONAL INTELLIGENCE SYSTEM</span>
    </button>
    <p role="status" className="rounded-full border border-sky-500/30 bg-[var(--surface-panel)] px-4 py-2 text-center font-mono text-[10px] tracking-[.15em] text-cyan-200">{LABELS[state]}</p>
  </div>;
}
