// One headless Claude Code session, the same flags for both setups. Node built-ins only.
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { boxKey } from "./eval-box.mjs";
import { childEnv, spawnIn } from "./eval-copy.mjs";

/** `hidden` lists folders the session must not read: they hold the answers. @type {(prompt: string, model: string, hidden: string[], usd: number) => string[]} */
export function claudeArgs(prompt, model, hidden, usd) {
  const blocked = ["gh", "git fetch", "git pull"].flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]);
  const github = ["github.com", "*.github.com", "githubusercontent.com", "*.githubusercontent.com"];
  const network = { strictAllowlist: true, allowedDomains: ["registry.npmjs.org"] };
  const settings = {
    // `allowUnsandboxedCommands: false` also makes Claude Code ignore the repo's own
    // excludedCommands and allowedDomains, so both setups get this sandbox.
    sandbox: {
      ...{ enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true },
      allowUnsandboxedCommands: false,
      network: { ...network, deniedDomains: github },
      filesystem: { denyRead: hidden },
      // The session's commands don't get the API key.
      credentials: { envVars: [{ name: "ANTHROPIC_API_KEY", mode: "deny" }] },
    },
    // `//path` is an absolute path in a permission rule.
    permissions: {
      deny: ["WebFetch", "WebSearch", ...blocked, ...hidden.map((dir) => `Read(/${dir}/**)`)],
    },
  };
  return [
    ...["-p", prompt, "--output-format", "stream-json", "--verbose", "--model", model],
    ...["--setting-sources", "project", "--strict-mcp-config"],
    ...["--permission-mode", "acceptEdits", "--settings", JSON.stringify(settings)],
    ...["--max-budget-usd", String(usd)],
  ];
}

// Tools that can ask GitHub, looked for once here-documents and quoted text are gone: a commit
// message may mention `gh`. A quoted `$(...)` runs, so it stays.
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2\b/g;
const QUOTED = /'[^']*'|"(?:\\.|[^"\\])*"/g;
const GH =
  /(^|[;&|(\n])\s*((\w+=\S*|env|command|timeout\s+\S+|if|then|elif|else|do|while|until|!|\{)\s+)*(\S*\/)?gh\s+\w/;
// A shell's `-c` string is a command, not quoted text.
const SHELL = /\b(bash|sh|zsh)\s+-\w*c\s+(["'])((?:\\.|(?!\2)[^\\])*)\2/g;
// `curl -f` on a wrong address: GitHub answered, but with nothing of the repo's.
const NOT_FOUND = /^.*curl: \(22\).*$/gm;
const GIT = /\bgit\s[^\n;&|]*\b(clone|fetch|pull|ls-remote|submodule|remote\s+(update|show))\b/;
const GET = /(^|[\s;&|(/])(curl|wget)\s/;
// An inline script counts only if it can make a request: an address alone may be test data.
const SCRIPT = /\b(python3?|node|bash|sh)\s+(-|"")/;
const REQUEST =
  /\bfetch\(|urlopen|urlretrieve|requests\.|https?\.(get|request)|\b(curl|wget|git)\b/;
const HOST = /\b(github\.com|githubusercontent\.com)\b/i;
// Commands that keep the answer in a file or a repository, so they print little or nothing.
const SAVES =
  /\bgit\s|\bwget\s|\s(-\w*o|--output)[\s=]*(?!\/dev\/null)[^\s=]|\s(-\w*O|--remote-name)\b|[^2&>]>>?\s*(?!\/dev\/null)[^\s&>]/;
const FETCHED = /^From \S*github\.com\b/m;
// Lines that a refusal prints. The words alone, such as "fetch failed", may be code GitHub sent.
const REFUSED =
  /^[\s*<]*(curl: \(\d+\)|connect tunnel failed|proxy tunneling failed|wget: |x-proxy-error:|connection blocked by|fatal: (unable to access|could not read)|error connecting to|to get started with github cli|permission to use |(uncaught )?[\w.]*error: .*(fetch failed|urlopen|tunnel|connect|resolve))/im;
const FAILED = /\bexit( code| status)?[:= ]*[1-9]/i;

/** @typedef {{ type: string, id: string, tool_use_id: string, name: string, text?: string,
 *   input: { command?: string }, is_error?: boolean, content?: string | Block[] }} Block */

/**
 * True when the transcript shows that GitHub answered: 100 characters or more, or a download that
 * was saved without an error. It can miss a request made by a script file: the sandbox is what
 * blocks GitHub, this only checks it. @type {(events: { message?: { content?: unknown } }[]) => boolean}
 */
export function leaked(events) {
  const blocks = /** @type {Block[]} */ (
    events.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []))
  );
  const uses = new Map(blocks.flatMap((b) => (b.type === "tool_use" ? [[b.id, b]] : [])));
  return blocks.some((b) => {
    const use = b.type === "tool_result" ? uses.get(b.tool_use_id) : undefined;
    if (!use) return false;
    const content = b.content ?? "";
    const full = typeof content === "string" ? content : content.map((c) => c.text ?? "").join("");
    const text = full.replace(NOT_FOUND, "");
    if (REFUSED.test(text)) return false;
    const long = text.trim().length >= 100;
    if (use.name.startsWith("Web")) return long && HOST.test(JSON.stringify(use.input));

    const command = use.input.command ?? "";
    const bare = command
      .replace(HEREDOC, '""')
      .replace(SHELL, "; $3")
      .replace(QUOTED, (quoted) => (/^".*\$\(/s.test(quoted) ? quoted : '""'));
    if (GIT.test(bare) && FETCHED.test(text)) return true;
    const script = SCRIPT.test(bare) && REQUEST.test(command);
    const asked = HOST.test(command) && (GIT.test(bare) || GET.test(bare) || script);
    if (!asked && !GH.test(bare)) return false;
    // A download next to a "not found" may be the one that found nothing, so it needs an answer.
    return long || (text === full && SAVES.test(bare) && !b.is_error && !FAILED.test(text));
  });
}

/** The events in JSON lines. @type {(text: string) => any[]} */
export const parse = (text) =>
  text.split("\n").flatMap((line) => {
    try {
      return line.startsWith("{") ? [JSON.parse(line)] : [];
    } catch {
      // A killed session can leave half a line.
      return [];
    }
  });

/**
 * Runs `claude` in `dir` for at most `minutes`, streaming to `transcript`. `stop` says why the
 * run is not graded, if it isn't; the numbers are the result event's, or null without one, and
 * `output` is its answer to `--json-schema`.
 * @type {(dir: string, args: string[], transcript: string, minutes: number) => { stop: { outcome: string, reason: string } | null,
 *   models: string[], tokens: number | null, costUsd: number | null, denied: unknown[] | null,
 *   minutes: number, output: unknown }}
 */
export function runSession(dir, args, transcript, minutes) {
  mkdirSync(dirname(transcript), { recursive: true });
  // Both go to files: a child left running that holds a pipe would keep spawnSync waiting.
  const out = openSync(transcript, "w");
  const err = openSync(`${transcript}.stderr`, "w");
  // Claude's login, and where it may keep temp files.
  const passed = [
    "CLAUDE_CONFIG_DIR",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "CLAUDE_CODE_TMPDIR",
    "ANTHROPIC_API_KEY",
  ];
  const own = Object.fromEntries(
    passed.flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])),
  );
  const started = Date.now();
  // Boxed: the key stays with a relay outside the box, and `claude` gets a token for it.
  const key = boxKey();
  const env = {
    ...childEnv(),
    ...(key === undefined ? own : {}),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  };
  const options = {
    env,
    stdio: /** @type {import("node:child_process").StdioOptions} */ (["ignore", out, err]),
    timeout: Math.round(minutes * 60_000),
    killSignal: /** @type {const} */ ("SIGKILL"),
  };
  const r = spawnIn(dir, "claude", args, options, key);
  const spent = Math.round((Date.now() - started) / 600) / 100;
  closeSync(out);
  closeSync(err);
  const code = /** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code;
  const late = code === "ETIMEDOUT";
  if (r.error && !late) throw new Error(`claude: ${r.error.message}`);
  const events = parse(readFileSync(transcript, "utf8"));
  const result = events.findLast((e) => e.type === "result");
  const capped = result?.subtype === "error_max_budget_usd";

  /** @type {(outcome: string, reason: string) => { outcome: string, reason: string }} */
  const why = (outcome, reason) => ({ outcome, reason });
  let stop = null;
  if (result?.is_error && !capped) {
    stop = why("interrupted", `claude failed: ${result.result ?? result.subtype}`);
  } else if (!result && !late) {
    const last = readFileSync(`${transcript}.stderr`, "utf8").trim().split("\n").at(-1);
    stop = why("interrupted", `claude gave no result event: ${last || `exit ${r.status}`}`);
  } else if (leaked(events)) stop = why("leaked", "an answer from GitHub");
  else if (late) stop = why("stopped early", "time cap");
  else if (capped) stop = why("stopped early", "cost cap");

  // Every token of every model, subagents included.
  const counts = ["input", "output", "cacheReadInput", "cacheCreationInput"];
  const usage = /** @type {Record<string, Record<string, number>>} */ (result?.modelUsage ?? {});
  const each = Object.values(usage).flatMap((m) => counts.map((c) => m[`${c}Tokens`] ?? 0));
  return {
    stop,
    models: Object.keys(usage),
    tokens: result ? each.reduce((sum, n) => sum + n, 0) : null,
    costUsd: result?.total_cost_usd ?? null,
    denied: result ? (result.permission_denials ?? []) : null,
    minutes: spent,
    // A late message of a background task can follow the result that has the answer.
    output: events.findLast((e) => e.structured_output)?.structured_output,
  };
}
