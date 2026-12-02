export function calendarDayWindow(timeZone: string, now = new Date()) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const parts = (date: Date) => Object.fromEntries(format.formatToParts(date).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  const local = parts(now);
  const midnight = (dayOffset: number) => {
    const target = Date.UTC(local.year, local.month - 1, local.day + dayOffset); let guess = target;
    for (let i = 0; i < 4; i++) { const at = parts(new Date(guess)); const delta = Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second) - target; if (!delta) break; guess -= delta; }
    return new Date(guess).toISOString();
  };
  return { start: midnight(0), end: midnight(1) };
}
