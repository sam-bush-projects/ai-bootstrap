// One headless Claude Code session, the same flags for both setups. Node built-ins only.
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { childEnv } from "./eval-copy.mjs";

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

// Tools that can ask GitHub, once quoted text and here-documents are gone: a commit message may
// mention `gh`. All but `gh` need a GitHub host somewhere in the command.
const TEXT = /<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2\b|'[^']*'|"(?:\\.|[^"\\])*"/g;
const GH = /(^|[;&|(\n])\s*gh\s+\w/;
const GET =
  /(^|[\s;&|(/])(curl|wget|git\s[^\n;&|]*\b(clone|fetch|pull|ls-remote|remote)|(python3?|node|bash|sh)\s+-)|\bfetch\(/;
const HOST = /\b(github\.com|githubusercontent\.com)\b/i;
// What a refusal says. Blocked words such as "403" alone could be code that GitHub sent.
const REFUSED =
  /tunnel failed|blocked[- ]by|could not resolve host|unable to access '|failed to connect|error connecting to|connection refused|fetch failed|gh auth login|has been denied/i;

/** @typedef {{ type: string, id: string, tool_use_id: string, name: string, text?: string,
 *   input: { command?: string }, content?: string | Block[] }} Block */

/**
 * True when the transcript shows that GitHub answered. A refusal, or under 100 characters such as
 * an exit code, is no answer. It can miss a request made by a script file: the sandbox is what
 * blocks GitHub, this only checks it. @type {(events: { message?: { content?: unknown } }[]) => boolean}
 */
export function leaked(events) {
  const blocks = /** @type {Block[]} */ (
    events.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []))
  );
  const asked = blocks.filter((b) => {
    if (b.type !== "tool_use") return false;
    if (b.name.startsWith("Web")) return HOST.test(JSON.stringify(b.input));
    const command = b.input.command ?? "";
    const bare = command.replace(TEXT, '""');
    return GH.test(bare) || (GET.test(bare) && HOST.test(command));
  });
  const ids = new Set(asked.map((b) => b.id));
  return blocks.some((b) => {
    if (b.type !== "tool_result" || !ids.has(b.tool_use_id)) return false;
    const content = b.content ?? "";
    const text = typeof content === "string" ? content : content.map((c) => c.text ?? "").join("");
    return text.trim().length >= 100 && !REFUSED.test(text);
  });
}

/** @type {(line: string) => any[]} */
const parse = (line) => {
  try {
    return line.startsWith("{") ? [JSON.parse(line)] : [];
  } catch {
    // A killed session can leave half a line.
    return [];
  }
};

/**
 * Runs `claude` in `dir` for at most `minutes`, streaming to `transcript`. `stop` says why the
 * run is not graded, if it isn't; the numbers are the result event's, or null without one.
 * @type {(dir: string, args: string[], transcript: string, minutes: number) => { stop: { outcome: string, reason: string } | null,
 *   models: string[], tokens: number | null, costUsd: number | null, denied: unknown[] }}
 */
export function runSession(dir, args, transcript, minutes) {
  mkdirSync(dirname(transcript), { recursive: true });
  // Both go to files: a child left running that holds a pipe would keep spawnSync waiting.
  const out = openSync(transcript, "w");
  const err = openSync(`${transcript}.stderr`, "w");
  const login = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];
  const own = Object.fromEntries(
    login.flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])),
  );
  const r = spawnSync("claude", args, {
    cwd: dir,
    env: { ...childEnv(), ...own, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
    stdio: ["ignore", out, err],
    timeout: Math.round(minutes * 60_000),
    killSignal: "SIGKILL",
  });
  closeSync(out);
  closeSync(err);
  const late = /** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code === "ETIMEDOUT";
  if (r.error && !late) throw new Error(`claude: ${r.error.message}`);
  const events = readFileSync(transcript, "utf8").split("\n").flatMap(parse);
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
    denied: result?.permission_denials ?? [],
  };
}
