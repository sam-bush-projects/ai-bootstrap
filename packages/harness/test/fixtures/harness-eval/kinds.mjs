// Scenarios of `Eval: #<pr>` and `Eval: plain` in `scripts/eval-requests.mjs`. See README.md.
import { byHand, issue, maker, MIN, MODEL, writeRun } from "./requests.mjs";

/** @typedef {ReturnType<ReturnType<typeof maker>>} Scenario */
/** @typedef {import("./requests.mjs").Did} Did */
/** @typedef {[before: Did[], after: Did[]]} Sides two runs each */

const PR = 12;
/** What `Math.random` returns: below 0.5 the run before the PR goes first. */
const FLIPS = [0.1, 0.9, 0.9, 0.1];
const models = { runs: [MODEL] };

const titled = (/** @type {string} */ title) => issue(5, { title });

/** Merges a branch that changes `path` into the template's `main`, which moved since it branched.
 * `before` is the merge's first parent. */
function merged(/** @type {Scenario} */ at, path = ".claude/rules/a.md") {
  const { git, write, commit } = at.template;
  git("branch", "side");
  const before = at.move("docs/testing.md", "main before the PR");
  git("switch", "-q", "side");
  write(path, "with the PR\n");
  commit("on the branch");
  git("switch", "-q", "main");
  const id = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
  const message = `feat: from the branch (#${PR})`;
  git(...id, "-c", "commit.gpgsign=false", "merge", "-q", "--no-ff", "-m", message, "side");
  return { before, merge: git("rev-parse", "HEAD") };
}

/** Tells the fake GitHub about a pull request. */
function pull(
  /** @type {Scenario} */ at,
  /** @type {string | null} */ sha,
  { number = PR, base = "main", isMerged = true } = {},
) {
  const merged_at = isMerged ? "2027-01-01T00:00:00Z" : null;
  const found = { number, merged_at, merge_commit_sha: sha, base: { ref: base } };
  at.edit((state) => (state.pulls = { [number]: found }));
}

/** Issue 5 as a pass saved it, with all its runs done: only the result is left to post. */
function prByHand(/** @type {Scenario} */ at, /** @type {Record<string, Sides>} */ tasks) {
  const { before, merge } = merged(at);
  pull(at, merge);
  const about = { setup: "current", model: MODEL };
  const all = Object.entries(tasks).flatMap(([task, sides]) =>
    sides.flatMap((dids, side) =>
      dids.map((did, i) => {
        const [arm, commit] = side ? ["with", merge] : ["before", before];
        const repeat = side * 2 + i + 1;
        return { task, repeat, arm, first: "before", setup: "current", commit, did };
      }),
    ),
  );
  at.earlier("5/request.json", {
    ...{ ...about, pr: PR, commit: merge, version: merge },
    before: { commit: before, version: before },
    ...{ url: issue(5).html_url, done: false },
    // JSON drops `did`.
    runs: all.map((run) => ({ ...run, did: undefined })),
  });
  for (const { task, repeat, commit, did } of all) {
    const own = { ...about, commit, version: commit };
    writeRun(at, 5, own, repeat, [task, did], Date.now(), models);
  }
}

/** @type {Did} */
const OK = [2, 0, 0, [], 3, 0.5, 10];
/** @type {Did} */
const BAD = [1, 1, 0, [], 1, 0.5, 5];
/** Stopped by the time cap: no hidden tests, regressions or cost. @type {Did} */
const CUT = [0, 0, 0, [], null, 0, 20];

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function kindScenarios(root, env) {
  const make = maker(root, env);

  /** A real pass on a merged PR. A usage limit in the fourth run, then a pass with other flips. */
  const real = async () => {
    const steps = Array.from({ length: 17 }, (_, i) => (i === 6 ? "limit" : "tinker"));
    const at = make("pr", [titled(`Eval: #${PR}`)], steps);
    const { before, merge } = merged(at);
    pull(at, merge);
    at.move(".claude/rules/a.md", "after the PR");
    const stopped = await at.pass(0, FLIPS);
    const ran = await at.pass(
      31 * MIN,
      FLIPS.map((flip) => 1 - flip),
    );
    return { before, merge, stopped, ran, request: at.request(5) };
  };

  /** One pass that has to refuse, and one more. */
  const refuse = async (
    /** @type {string} */ name,
    /** @type {string} */ title,
    /** @type {(at: Scenario) => void} */ set = () => {},
  ) => {
    const at = make(name, [titled(title)]);
    set(at);
    return [await at.pass(), await at.pass()];
  };
  const pr = `Eval: #${PR}`;
  /** The PR that brought the harness: nothing to compare with before it. */
  const oldest = (/** @type {Scenario} */ at) => {
    const { git, write, commit } = at.template;
    git("switch", "-q", "--orphan", "new");
    write("README.md", "no harness yet\n");
    commit("start");
    write(".claude/rules/a.md", "the harness\n");
    const sha = commit(`feat: the harness (#${PR})`);
    git("switch", "-q", "-C", "main");
    pull(at, sha);
  };
  /** Refused for its title, then renamed, reopened and refused for its PR. */
  const reopened = async () => {
    const at = make("reopened", [titled("Eval: everything")]);
    await at.pass();
    at.edit((state) => {
      for (const one of state.issues) Object.assign(one, { title: "Eval: #99", state: "open" });
    });
    return at.pass();
  };
  const refusals = {
    open: refuse("open", pr, (at) => pull(at, merged(at).merge, { isMerged: false })),
    closed: refuse("closed-pr", pr, (at) => pull(at, null, { isMerged: false })),
    branch: refuse("branch", pr, (at) => pull(at, merged(at).merge, { base: "dev" })),
    missing: refuse("missing", "Eval: #99"),
    unmeasured: refuse("unmeasured", pr, (at) => pull(at, merged(at, "docs/specs/other.md").merge)),
    oldest: refuse("oldest", pr, oldest),
    title: refuse("title", "Eval: everything"),
  };

  /** The result of a PR, from runs written by hand. */
  const posted = (/** @type {string} */ name, /** @type {Record<string, Sides>} */ tasks) => {
    const at = make(name, [titled(pr)]);
    prByHand(at, tasks);
    return at.pass();
  };
  const worse = () =>
    posted("pr-worse", {
      demo: [
        [OK, OK],
        [BAD, [1, 1, 0, [], 2, 0.5, 5]],
      ],
      // One failed before, so it is no news that both fail now.
      again: [
        [OK, CUT],
        [BAD, BAD],
      ],
    });
  const fine = () =>
    posted("pr-fine", {
      demo: [
        [OK, OK],
        [OK, BAD],
      ],
      again: [
        [OK, BAD],
        [BAD, BAD],
      ],
    });

  /** A test of `main`, then a PR's and a plain one, which finished later. */
  const last = async () => {
    const done = [1, 2, 3].map((n) => issue(n, { state: "closed" }));
    const at = make("last", [...done, issue(5)]);
    const [main, other, now] = ["a", "b", "c"].map((name) => at.move(".claude/rules/a.md", name));
    const tasks = { demo: OK, again: OK };
    const day = (/** @type {number} */ n) => `2026-11-0${n}T12:00:00.000Z`;
    byHand(at, 1, String(main), Date.now(), models, tasks, day(5));
    const about = { model: MODEL, runs: [], done: true };
    const version = { setup: "current", commit: other, version: other };
    at.earlier("2/request.json", { ...about, ...version, pr: PR, finished: day(7) });
    at.earlier("3/request.json", { ...about, setup: "plain", finished: day(9) });
    byHand(at, 5, String(now), Date.now(), models, tasks);
    return { main: String(main), ran: await at.pass() };
  };

  /** `Eval: plain` after a test that both tasks passed. The first task's run fails. */
  const plain = async () => {
    const steps = ["wrong", "tinker", "good", "tinker"];
    const at = make("plain", [issue(1, { state: "closed" }), titled("Eval: plain")], steps);
    byHand(at, 1, at.first, Date.now(), models, { demo: OK, again: OK });
    const ran = await at.pass();
    return { first: at.first, ran, request: at.request(5) };
  };
  /** A finished plain request with no test before it: only the result is left. */
  const alone = () => {
    const at = make("plain-first", [titled("Eval: plain")]);
    const about = { setup: "plain", model: MODEL };
    const runs = ["demo", "again"].map((task) => ({
      ...{ task, repeat: 1, arm: "plain", setup: "plain" },
    }));
    at.earlier("5/request.json", { ...about, url: issue(5).html_url, runs, done: false });
    for (const { task } of runs) writeRun(at, 5, about, 1, [task, OK], Date.now(), models);
    return at.pass();
  };

  const names = Object.keys(refusals);
  const [pass, bad, good, main, bare, first, again, ...said] = await Promise.all([
    real(),
    worse(),
    fine(),
    last(),
    plain(),
    alone(),
    reopened(),
    ...Object.values(refusals),
  ]);
  return {
    ...{ pr: pass, worse: bad, fine: good, last: main, plain: bare, plainFirst: first },
    reopened: again,
    refused: Object.fromEntries(names.map((name, i) => [name, said[i] ?? []])),
  };
}
