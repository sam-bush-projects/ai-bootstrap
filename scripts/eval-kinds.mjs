// What a request's title asks for: which harness, and which runs
// (docs/specs/harness-eval-on-request.md). Node built-ins only.
import { git } from "./eval-copy.mjs";
import { harnessVersion } from "./eval-current.mjs";

/** @typedef {{ task: string, repeat: number, arm: "current" | "before" | "with" | "plain",
 *   first?: string, setup: "current" | "plain", commit?: string, extra?: boolean }} Run
 * `first` is the arm that the coin flip of its pair put first. `extra` is the second run of a task
 * that failed. */
/** What is tested. Without `commit` it is no harness. With `pr`, `commit` is its merge and `before`
 * the commit before that.
 * @typedef {{ setup: "current" | "plain", commit?: string, version?: string, pr?: number,
 *   before?: { commit: string, version: string } }} Tested */
/** @typedef {{ merged_at: string | null, merge_commit_sha: string, base: { ref: string } }} Pull */

/**
 * What to freeze for the request titled `title`, or why it starts nothing. `harness` is the
 * template's bare repo, and `pull` returns nothing for a pull request that does not exist.
 * @param {string} title
 * @param {{ harness: string, tasks: { name: string }[], pull: (pr: number) => Pull | undefined }} at
 * @returns {{ refused: string } | { tested: Tested, runs: Run[] }}
 */
export function requested(title, { harness, tasks, pull }) {
  const at = (/** @type {string} */ rev) => {
    const commit = git(harness, "rev-parse", rev);
    return { commit, version: harnessVersion(harness, commit) };
  };
  const once = (/** @type {"current" | "plain"} */ setup, /** @type {string=} */ commit) =>
    tasks.map(({ name }) => ({ task: name, repeat: 1, arm: setup, setup, commit }));

  if (title === "Eval: plain") return { tested: { setup: "plain" }, runs: once("plain") };
  if (title === "Eval: main") {
    const main = at("refs/heads/main");
    if (!main.version) return { refused: "`main` has no harness." };
    return { tested: { setup: "current", ...main }, runs: once("current", main.commit) };
  }
  const pr = Number(/^Eval: #([1-9]\d*)$/.exec(title)?.[1]);
  if (!pr) {
    return { refused: "the title is none of `Eval: main`, `Eval: #<pr>` and `Eval: plain`." };
  }
  const found = pull(pr);
  if (!found) return { refused: `there is no pull request #${pr}.` };
  if (!found.merged_at) return { refused: `#${pr} is not merged.` };
  if (found.base.ref !== "main") return { refused: `#${pr} was not merged into \`main\`.` };
  const merge = at(found.merge_commit_sha);
  if (merge.version !== merge.commit) return { refused: `#${pr} changed no harness file.` };
  const { version, commit: parent } = at(`${merge.commit}~1`);
  if (!version) return { refused: `there was no harness before #${pr}.` };
  const before = { commit: parent, version };
  // Two pairs per task. A coin flip picks who goes first, so neither side always gets the fresher
  // usage window.
  const runs = tasks.flatMap(({ name }) =>
    [0, 1].flatMap((pair) => {
      const arms = /** @type {const} */ (["before", "with"]);
      const order = Math.random() < 0.5 ? arms : arms.toReversed();
      return order.map((arm, i) => {
        const { commit } = arm === "with" ? merge : before;
        const repeat = pair * 2 + i + 1;
        return {
          task: name,
          repeat,
          arm,
          first: order[0],
          setup: /** @type {const} */ ("current"),
          commit,
        };
      });
    }),
  );
  return { tested: { setup: "current", ...merge, pr, before }, runs };
}
