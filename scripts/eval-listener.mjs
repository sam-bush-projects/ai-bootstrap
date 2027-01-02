// `pnpm eval:requests --install`: a systemd user service and a timer that starts a pass every 5
// minutes from this clone, which pulls `main` first (docs/specs/harness-eval-on-request.md).
// `--uninstall` removes both. Node built-ins only.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { keyFile } from "./eval-box.mjs";
import { git, must } from "./eval-copy.mjs";

const SERVICE = "harness-eval.service";
const TIMER = "harness-eval.timer";

const systemctl = (/** @type {string[]} */ ...args) =>
  must(import.meta.dirname, "systemctl", ["--user", ...args], process.env);

const units = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd/user");

// In a unit, `%` starts a specifier.
const plain = (/** @type {string} */ text) => text.replaceAll("%", "%%");
/** One word of an `Environment=` line. */
const word = (/** @type {string} */ text) => `"${plain(text.replace(/[\\"]/g, "\\$&"))}"`;
/** One word of a command line, where `$` starts a variable too. */
const argument = (/** @type {string} */ text) => word(text).replaceAll("$", "$$$$");

/** The two unit files for the clone at `clone`. @type {(clone: string) => Record<string, string>} */
function files(clone) {
  const node = dirname(process.execPath);
  // Not the folders that `pnpm` adds for its scripts.
  const others = (process.env.PATH ?? "")
    .split(delimiter)
    .filter((dir) => isAbsolute(dir) && dir !== node && !dir.split(sep).includes("node_modules"));
  const service = [
    "[Unit]",
    "Description=One pass of the harness eval requests",
    "",
    "[Service]",
    "Type=oneshot",
    // Unquoted: systemd would take quotes as part of the folder.
    `WorkingDirectory=${plain(clone)}`,
    `Environment=${word(`PATH=${[node, ...others].join(delimiter)}`)}`,
    "Environment=TMPDIR=/var/tmp",
    `EnvironmentFile=-${plain(keyFile())}`,
    // Only the pass needs the key.
    "ExecStartPre=/usr/bin/env -u ANTHROPIC_API_KEY git pull --ff-only origin main",
    `ExecStart=${argument(process.execPath)} ${argument(join(clone, "scripts/eval-requests.mjs"))}`,
  ];
  const timer = [
    "[Unit]",
    "Description=A pass of the harness eval requests every 5 minutes",
    "",
    "[Timer]",
    "OnCalendar=*:0/5",
    "",
    "[Install]",
    "WantedBy=timers.target",
  ];
  return { [SERVICE]: `${service.join("\n")}\n`, [TIMER]: `${timer.join("\n")}\n` };
}

export function install() {
  // First, so that nothing is written where there is no systemd.
  systemctl("show-environment");
  const clone = resolve(import.meta.dirname, "..");
  const branch = git(clone, "rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") {
    throw new Error(`this clone is on ${branch}, not main: the service runs only merged code`);
  }
  mkdirSync(units(), { recursive: true });
  for (const [name, text] of Object.entries(files(clone))) {
    const path = join(units(), name);
    if (!existsSync(path) || readFileSync(path, "utf8") !== text) writeFileSync(path, text);
  }
  systemctl("daemon-reload");
  systemctl("enable", "--now", TIMER);
  process.stdout.write(`eval-requests: ${TIMER} starts a pass every 5 minutes from ${clone}\n`);
  if (!existsSync(keyFile())) {
    process.stdout.write(`eval-requests: no key file yet at ${keyFile()} (docs/setup.md)\n`);
  }
}

export function uninstall() {
  systemctl("show-environment");
  if (existsSync(join(units(), TIMER))) systemctl("disable", "--now", TIMER);
  for (const name of [SERVICE, TIMER]) rmSync(join(units(), name), { force: true });
  systemctl("daemon-reload");
  process.stdout.write(
    "eval-requests: the service and the timer are removed; a running test stops if you close its issue\n",
  );
}
