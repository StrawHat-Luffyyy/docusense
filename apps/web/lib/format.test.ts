import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { formatBytes, getRelativeTime } from "@/lib/format";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-01-10T12:00:00Z");
});
afterEach(() => vi.useRealTimers());

test.each([
  [0, "0 B"],
  [512, "512 B"],
  [1536, "1.5 KB"],
  [50 * 1024 * 1024, "50 MB"],
  [2 * 1024 ** 4, "2048 GB"],
])("formatBytes(%i) is %s", (bytes, expected) => {
  expect(formatBytes(bytes)).toBe(expected);
});

test.each([
  ["2026-01-10T11:59:40Z", "just now"],
  ["2026-01-10T11:15:00Z", "45m ago"],
  ["2026-01-10T09:00:00Z", "3h ago"],
  ["2026-01-08T12:00:00Z", "2d ago"],
])("getRelativeTime(%s) is %s", (date, expected) => {
  expect(getRelativeTime(date)).toBe(expected);
});
