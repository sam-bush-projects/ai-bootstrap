// One headless Claude Code session, the same flags for both setups. Node built-ins only.
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { childEnv } from "./eval-copy.mjs";

/** `hidden` lists folders the session must not read: they hold the answers. @type {(prompt: string, model: string, hidden: string[]) => string[]} */
export function claudeArgs(prompt, model, hidden) {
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
  ];
}

/**
 * Runs `claude` in `dir`, streaming to `transcript`, and returns the result event's numbers.
 * No result event, or an error result, throws, so such a session is never scored.
 * @type {(dir: string, args: string[], transcript: string) => { models: string[], tokens: number, costUsd: number, denied: unknown[] }}
 */
export function runSession(dir, args, transcript) {
  mkdirSync(dirname(transcript), { recursive: true });
  const out = openSync(transcript, "w");
  const login = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];
  const own = Object.fromEntries(
    login.flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])),
  );
  const env = { ...childEnv(), ...own, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
  /** @type {import("node:child_process").StdioOptions} */
  const stdio = ["ignore", out, "pipe"];
  const r = spawnSync("claude", args, { cwd: dir, env, stdio, maxBuffer: 256 * 1024 * 1024 });
  closeSync(out);
  if (r.error) throw new Error(`claude: ${r.error.message}`);
  const lines = readFileSync(transcript, "utf8").split("\n");
  const event = lines.findLast((l) => l.startsWith("{") && JSON.parse(l).type === "result");
  if (!event) {
    const why = String(r.stderr).trim().split("\n").at(-1) || `exit ${r.status}`;
    throw new Error(`claude gave no result event: ${why}`);
  }
  const result = JSON.parse(event);
  if (result.is_error) throw new Error(`claude failed: ${result.result ?? result.subtype}`);
  // Every token of every model, subagents included.
  const counts = ["input", "output", "cacheReadInput", "cacheCreationInput"];
  const models = /** @type {Record<string, number>[]} */ (Object.values(result.modelUsage));
  const each = models.flatMap((m) => counts.map((c) => m[`${c}Tokens`] ?? 0));
  const tokens = each.reduce((sum, n) => sum + n, 0);
  const denied = result.permission_denials;
  return { models: Object.keys(result.modelUsage), tokens, costUsd: result.total_cost_usd, denied };
}
