export function JarvisLogo() {
  return <svg viewBox="0 0 100 100" aria-hidden="true" className="h-11 w-11 shrink-0 text-cyan-300 drop-shadow-[0_0_8px_var(--theme-glow)]">
    <circle cx="50" cy="50" r="46" fill="var(--surface-base)" stroke="currentColor" strokeWidth="1" opacity=".8" />
    <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" strokeWidth="4" strokeDasharray="42 9 14 9" />
    <circle cx="50" cy="50" r="32" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 5" opacity=".65" />
    <path d="M50 18 78 66H22Z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="1.5" />
    <path d="M38 36H62V55Q62 68 49 68Q36 68 36 56" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />
    <path d="M50 4V12M50 88V96M4 50H12M88 50H96" stroke="currentColor" strokeWidth="2" />
  </svg>;
}
