// review-gate (PreToolUse: Bash).
// Denies `git push` unless the tree being pushed has a record from a passing
// in-session review (written by review-record). Fails closed. Not a security boundary.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fromCommandName, gitSubcommand, parseCommands } from "./lib/shell.mjs";
import { isMain, runGuard } from "./lib/protocol.mjs";

/** @typedef {import("./lib/protocol.mjs").HookInput} HookInput */

/**
 * @param {string} cwd
 * @param {string[]} args
 */
function git(cwd, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  );
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args[0]}: ${(r.stderr ?? "").trim()}`);
  return r.stdout.trim();
}

/**
 * The source refs a `git push` pushes: HEAD without a refspec, else each source.
 * @param {string[]} args Arguments after `push`.
 */
function pushSources(args) {
  /** @type {string[]} */
  const positional = [];
  for (let j = 0; j < args.length; j++) {
    const a = /** @type {string} */ (args[j]);
    if (a === "--") {
      positional.push(...args.slice(j + 1));
      break;
    }
    if (a.startsWith("-")) {
      if (["--repo", "--receive-pack", "--exec", "--push-option", "-o"].includes(a)) j++;
      continue;
    }
    positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) return ["HEAD"];
  return refspecs.map((r) => r.replace(/^\+/, "").split(":")[0] ?? "").filter((src) => src !== "");
}

/**
 * Decides one PreToolUse call.
 * @param {HookInput} input
 * @returns {{ allow: boolean, reason?: string }}
 */
export function decide(input) {
  if (input.tool_name !== "Bash") return { allow: true };
  const command = input.tool_input?.command;
  if (typeof command !== "string") throw new Error("tool_input.command is not a string");

  for (const words of parseCommands(command)) {
    const [name, ...args] = fromCommandName(words.filter((w) => !w.redirect).map((w) => w.text));
    if (name?.split("/").pop() !== "git") continue;
    const sub = gitSubcommand(args);
    if (sub[0] !== "push") continue;

    const cwd = input.cwd ?? process.cwd();
    const top = git(cwd, ["rev-parse", "--show-toplevel"]);
    for (const src of pushSources(sub.slice(1))) {
      const tree = git(top, ["rev-parse", `${src}^{tree}`]);
      if (!existsSync(join(top, ".claude", "reviews", `${tree}.json`))) {
        return {
          allow: false,
          reason:
            `review-gate: denied: no passing in-session review of the content you are pushing (tree ${tree.slice(0, 7)}). ` +
            "Run the reviewer subagent with only the spec path and the base ref, fix any blocking findings, commit, and push again.",
        };
      }
    }
  }
  return { allow: true };
}

if (isMain(import.meta.url)) await runGuard("review-gate", decide);
