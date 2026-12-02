import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarDayWindow } from "../src/lib/calendar-time.ts";
test("India day boundaries use the user's date rather than UTC/server midnight", () => {
  const result = calendarDayWindow("Asia/Kolkata", new Date("2026-12-02T20:30:00Z")); assert.equal(result.start, "2026-12-02T18:30:00.000Z"); assert.equal(result.end, "2026-12-03T18:30:00.000Z");
});
test("calendar windows follow 23-hour and 25-hour DST days", () => {
  const spring = calendarDayWindow("America/New_York", new Date("2026-03-08T16:00:00Z")); assert.equal((Date.parse(spring.end) - Date.parse(spring.start)) / 3600000, 23);
  const fall = calendarDayWindow("America/New_York", new Date("2026-11-01T16:00:00Z")); assert.equal((Date.parse(fall.end) - Date.parse(fall.start)) / 3600000, 25);
  assert.throws(() => calendarDayWindow("invalid/timezone"));
});
