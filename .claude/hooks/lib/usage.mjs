// What statusline.mjs, usage-watch.mjs and stop-check.mjs share: the files, the
// usage windows and the record of warnings.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const projectDir =
  process.env.CLAUDE_PROJECT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const usageFile = join(projectDir, ".claude", "usage.json");
export const warnedFile = join(projectDir, ".claude", "usage-warned.json");

/** The `rate_limits` windows that are watched. */
export const WINDOWS = [
  { key: "five_hour", name: "5-hour", short: "5h" },
  { key: "seven_day", name: "7-day", short: "7d" },
];

/**
 * The watched windows of `source` that have a finite percentage and reset time.
 * @param {unknown} source `rate_limits`, or the saved usage file.
 */
export function validWindows(source) {
  const data = /** @type {Record<string, any>} */ (source ?? {});
  return WINDOWS.flatMap((window) => {
    const { used_percentage, resets_at } = data[window.key] ?? {};
    return Number.isFinite(used_percentage) && Number.isFinite(resets_at)
      ? [{ ...window, used_percentage, resets_at }]
      : [];
  });
}

/**
 * Which windows each session was warned about: `{session: {window: resets_at}}`,
 * without the windows that have reset. A `<window>_handoff` key with the same
 * time says that the warning's handoff stop was used.
 * @param {number} now Epoch seconds.
 * @returns {Record<string, Record<string, number>>}
 */
export function readWarned(now) {
  try {
    const record = JSON.parse(readFileSync(warnedFile, "utf8"));
    const sessions = Object.entries(record).flatMap(([id, windows]) => {
      const live = Object.entries(windows).filter(([, resetsAt]) => resetsAt > now);
      return live.length > 0 ? [[id, Object.fromEntries(live)]] : [];
    });
    return Object.fromEntries(sessions);
  } catch {
    return {};
  }
}

/**
 * True if this stop is the session's handoff stop: the first one after a warning
 * about a window that has not reset. Marks every such window as used. False if
 * the mark can't be written, so the stop is never a handoff stop twice.
 * @param {string | undefined} sessionId
 * @param {number} now Epoch seconds.
 */
export function claimHandoffStop(sessionId, now) {
  if (!sessionId) return false;
  const warned = readWarned(now);
  const seen = warned[sessionId] ?? {};
  const unused = WINDOWS.filter(
    ({ key }) => seen[key] !== undefined && seen[`${key}_handoff`] !== seen[key],
  );
  if (unused.length === 0) return false;
  for (const { key } of unused) seen[`${key}_handoff`] = seen[key];
  try {
    writeFileSync(warnedFile, JSON.stringify(warned));
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a last reply names the usage limit. A missing or empty reply counts as
 * naming it: there is nothing to judge.
 * @param {unknown} reply
 */
export function namesLimit(reply) {
  if (typeof reply !== "string" || reply === "") return true;
  return /usage limit|5-hour limit|7-day limit/i.test(reply);
}
