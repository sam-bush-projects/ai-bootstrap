// Adds a ready PR to the merge queue: `pnpm pr:queue <n> [--repo owner/name]`.
// The only way an agent queues a PR (docs/specs/agent-queue.md). It reads GitHub through `gh api`
// and, only if the PR meets every condition, turns on auto-merge for the head commit it checked.
// Exit 0: queued. Exit 1: one `pr-queue: not queued:` line per failed condition. Exit 2: bad
// arguments, a `gh` error or unknown mergeability (one `pr-queue:` line on stderr). Only the last
// call writes. Node built-ins only.
import { execFileSync, spawnSync } from "node:child_process";

const PAGE = 100;
/** Conclusions of a finished check run that do not block. */
const PASSED = new Set(["success", "neutral", "skipped"]);
/** Review states that replace a reviewer's earlier one; COMMENTED changes nothing. */
const DECISIONS = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);
/** Reviewers whose reviews count. Anyone can review a PR in a public repository. */
const REVIEWERS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const MUTATION = `mutation($id: ID!, $oid: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, expectedHeadOid: $oid }) {
    pullRequest { number }
  }
}`;

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`pr-queue: ${reason.replace(/\s+/g, " ").trim()}\n`);
  process.exit(2);
}

// An unexpected response shape is an error like any other: nothing is queued.
process.on("uncaughtException", (error) => fail(`unexpected error: ${error.message}`));

/**
 * Runs `gh api` and returns the parsed response. Any error ends the script.
 * @param {string[]} args
 * @returns {any}
 */
function api(args) {
  const r = spawnSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) fail(`gh api ${args[0]} failed: ${r.error?.message ?? r.stderr}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return fail(`gh api ${args[0]} did not return JSON`);
  }
}

/**
 * Every item of a list, page by page until a short one. Not `--paginate`, which can stop early in
 * cloud sessions.
 * @param {string} path
 * @param {string} [field] the list's key, when the response is an object
 * @returns {any[]}
 */
function list(path, field) {
  const items = [];
  for (let page = 1; ; page++) {
    const body = api([`${path}?per_page=${PAGE}&page=${page}`]);
    const found = field ? body?.[field] : body;
    if (!Array.isArray(found)) fail(`gh api ${path} did not return a list`);
    items.push(...found);
    if (found.length < PAGE) return items;
  }
}

/**
 * The approvals the branch rules require for this PR.
 * @param {any} pr
 * @param {any[]} rules
 * @returns {number}
 */
function approvalsRequired(pr, rules) {
  const params = rules.filter((r) => r.type === "pull_request").map((r) => r.parameters);
  const count = Math.max(0, ...params.map((p) => p.required_approving_review_count ?? 0));
  // GitHub ignores the extra approval when none is required.
  const extra = params.some((p) => p.require_extra_approval_for_unattributed_changes);
  return count > 0 && extra && pr.user.type === "Bot" ? count + 1 : count;
}

/**
 * Check runs and commit statuses that have not passed, and required checks that are missing.
 * @param {any[]} rules
 * @param {any[]} runs
 * @param {any[]} statuses
 * @returns {string[]}
 */
function checkReasons(rules, runs, statuses) {
  // `pr-conflicts.yml` cancels runs across PRs: a cancelled run that a newer one replaced is fine.
  const replaced = (/** @type {any} */ run) =>
    run.conclusion === "cancelled" &&
    runs.some(
      (other) =>
        other.id > run.id &&
        other.name === run.name &&
        other.app?.id === run.app?.id &&
        PASSED.has(other.conclusion),
    );
  const reasons = [];
  for (const run of runs) {
    if (run.status !== "completed") reasons.push(`check "${run.name}" has not finished`);
    else if (!PASSED.has(run.conclusion) && !replaced(run)) {
      reasons.push(`check "${run.name}" finished as ${run.conclusion}`);
    }
  }
  for (const { context, state } of statuses) {
    if (state !== "success") reasons.push(`commit status "${context}" is ${state}`);
  }
  const required = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => r.parameters.required_status_checks);
  for (const { context, integration_id: app } of required) {
    const ran = runs.some((r) => r.name === context && (app == null || r.app?.id === app));
    if (!ran && !statuses.some((s) => s.context === context)) {
      reasons.push(`required check "${context}" is missing`);
    }
  }
  return reasons;
}

/**
 * Why the PR may not be queued; empty when it is ready.
 * @param {{ pr: any, rules: any[], reviews: any[], runs: any[], statuses: any[] }} data
 * @returns {string[]}
 */
function notReadyReasons({ pr, rules, reviews, runs, statuses }) {
  const reasons = [];
  if (pr.state !== "open") reasons.push("the PR is closed");
  if (pr.draft) reasons.push("the PR is a draft");
  // `head.repo` is null when the fork was deleted.
  if (pr.head.repo?.full_name !== pr.base.repo.full_name) reasons.push("the PR is from a fork");
  if (pr.base.ref !== pr.base.repo.default_branch) {
    reasons.push(`the PR targets ${pr.base.ref}, not the default branch`);
  }
  if (!rules.some((r) => r.type === "merge_queue")) {
    reasons.push("the default branch has no merge_queue rule");
  }
  if (pr.state === "open" && pr.mergeable === false) {
    reasons.push("the PR has a conflict with its base");
  }
  const required = approvalsRequired(pr, rules);
  if (required > 0) {
    /** Each reviewer's latest decision; GitHub lists reviews oldest first. */
    const latest = new Map(
      reviews
        .filter((r) => DECISIONS.has(r.state) && REVIEWERS.has(r.author_association))
        .map((r) => [r.user?.login, r.state]),
    );
    const by = (/** @type {string} */ state) =>
      [...latest.keys()].filter((k) => latest.get(k) === state);
    const approved = by("APPROVED").length;
    if (approved < required) reasons.push(`${approved} of ${required} required approving reviews`);
    const blocking = by("CHANGES_REQUESTED");
    if (blocking.length) reasons.push(`changes requested by ${blocking.join(", ")}`);
  }
  return [...reasons, ...checkReasons(rules, runs, statuses)];
}

/**
 * The repository: --repo, then the origin remote.
 * @param {string | undefined} repo
 * @returns {string}
 */
function resolveRepo(repo) {
  if (repo !== undefined) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) fail(`--repo ${JSON.stringify(repo)} is not owner/name`);
    return repo;
  }
  let url = "";
  try {
    url = execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // Falls through to the error below.
  }
  const match = /github\.com[:/]([\w.-]+\/[\w.-]+?)(\.git)?\/?$/.exec(url);
  return match?.[1] ?? fail("cannot find the repository: pass --repo owner/name");
}

const [number = "", flag, value, ...rest] = process.argv.slice(2);
if (!/^[1-9]\d*$/.test(number) || rest.length || (flag && (flag !== "--repo" || !value))) {
  fail("usage: pr-queue <n> [--repo owner/name]");
}
const repo = `repos/${resolveRepo(value)}`;

const pr = api([`${repo}/pulls/${number}`]);
const branch = pr.base.repo.default_branch.split("/").map(encodeURIComponent).join("/");
const rules = list(`${repo}/rules/branches/${branch}`);
const reasons = notReadyReasons({
  pr,
  rules,
  reviews: approvalsRequired(pr, rules) ? list(`${repo}/pulls/${number}/reviews`) : [],
  runs: list(`${repo}/commits/${pr.head.sha}/check-runs`, "check_runs"),
  statuses: list(`${repo}/commits/${pr.head.sha}/status`, "statuses"),
});
if (reasons.length) {
  for (const reason of reasons) process.stdout.write(`pr-queue: not queued: ${reason}\n`);
  process.exit(1);
}
if (pr.mergeable !== true)
  fail("GitHub has not worked out yet whether the PR conflicts; try again");

// No mergeMethod: the queue sets it.
const query = `query=${MUTATION}`;
const result = api(["graphql", "-f", query, "-f", `id=${pr.node_id}`, "-f", `oid=${pr.head.sha}`]);
if (result.errors?.length) fail(`GraphQL: ${result.errors[0].message}`);
process.stdout.write(`pr-queue: queued #${number} at ${pr.head.sha.slice(0, 7)}\n`);
