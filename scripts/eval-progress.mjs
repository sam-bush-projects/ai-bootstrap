// What lets a pass of `pnpm eval:requests` be left alone: one pass at a time, and `progress.json`
// next to a request, which has the crashes in a row and the wait after a failed session
// (docs/specs/harness-eval-on-request.md). Node built-ins only.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { repeated, write } from "./eval-copy.mjs";
import { firstLine } from "./harness-eval.mjs";

const WAIT = 30 * 60_000;
const QUIET = 24 * 60 * 60_000;
const CRASHES = 3;
// Only these are not a crash: an unknown error must lead to a stop, not to paying for more.
const LIMIT =
  /\b(usage|session|weekly|rate|hour) limit|\brate_limit|\bout of\b.*\busage\b|\b(hit|reached) your\b.*\blimit|\bcredit|\blog ?in\b|\bapi key\b|authenticat|\btoken has expired\b/i;

/** Kept here: the lock would go when the database is garbage-collected. @type {DatabaseSync} */
let held;

/**
 * False while another pass holds the lock of `runs`. A SQLite lock, which the kernel drops when the
 * pass dies. Not a file with a process ID: after a reboot another process may have the old ID. Not
 * a socket: the Claude Code sandbox blocks it.
 * @type {(runs: string) => boolean}
 */
export function lock(runs) {
  mkdirSync(runs, { recursive: true });
  held = new DatabaseSync(join(runs, "requests.lock"));
  try {
    held.exec("BEGIN EXCLUSIVE");
    return true;
  } catch (error) {
    // SQLITE_BUSY
    if (/** @type {{ errcode?: number }} */ (error).errcode === 5) return false;
    throw error;
  }
}

/** `since` is the start of the test or the last finished session.
 * @typedef {{ since: number, crashes: number, failedAt?: number, error?: string }} Progress */

/** @type {(out: string) => Progress} */
function progress(out) {
  const path = join(out, "progress.json");
  return existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8"))
    : { since: Date.now(), crashes: 0 };
}

/** @type {(out: string, data: Progress) => void} */
const keep = (out, data) => write(join(out, "progress.json"), `${JSON.stringify(data)}\n`);

/**
 * Runs one session and notes how it ended. It is written as one more crash before it starts, so a
 * pass that is killed, or a grading that throws, counts too. True if it has to be repeated.
 * @type {(out: string, run: () => { outcome: string, reason?: string }) => boolean}
 */
export function tracked(out, run) {
  const { since, crashes } = progress(out);
  /** @type {(count: number, error: string) => void} */
  const failed = (count, error) =>
    keep(out, { since, crashes: count, failedAt: Date.now(), error });
  failed(crashes + 1, "the pass ended during a session");
  let ended;
  try {
    ended = run();
  } catch (error) {
    failed(crashes + 1, firstLine(error));
    throw error;
  }
  const { outcome, reason = outcome } = ended;
  if (!repeated(outcome)) {
    keep(out, { since: Date.now(), crashes: 0 });
    return false;
  }
  // A leak repeats, and only the budget bounds it.
  const crash = outcome === "interrupted" && !LIMIT.test(reason);
  // It can reach the public issue: one line.
  failed(crashes + (crash ? 1 : 0), firstLine(reason));
  return true;
}

/** Why the crashes stop the test, if they do. @type {(out: string) => string | undefined} */
export function tooManyCrashes(out) {
  const { crashes, error } = progress(out);
  return crashes < CRASHES ? undefined : `${CRASHES} crashes in a row, the last: ${error}`;
}

/** Until when no session starts, after one that failed. @type {(out: string) => Date | undefined} */
export function waitingUntil(out) {
  const { failedAt } = progress(out);
  if (failedAt === undefined || Date.now() >= failedAt + WAIT) return undefined;
  return new Date(failedAt + WAIT);
}

/** What to tell the issue when nothing has finished for a day. @type {(out: string) => string | undefined} */
export function silence(out) {
  const { since, error } = progress(out);
  if (Date.now() - since < QUIET) return undefined;
  return `No run of this test has finished in 24 hours. The last error: ${error}`;
}
