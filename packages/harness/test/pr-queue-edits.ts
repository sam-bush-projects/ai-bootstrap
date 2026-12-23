// Ways to change the ready PR in fixtures/pr-queue/ready.json, for pr-queue.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const ready = readFileSync(
  join(import.meta.dirname, "fixtures/pr-queue/ready.json"),
  "utf8",
);
export const PR = "repos/o/r/pulls/7";
export const RULES = "repos/o/r/rules/branches/main";
export const { sha } = (JSON.parse(ready) as { [PR]: [{ head: { sha: string } }] })[PR][0].head;
export const RUNS = `repos/o/r/commits/${sha}/check-runs`;
export const STATUS = `repos/o/r/commits/${sha}/status`;

export type Obj = Record<string, unknown>;
export type Data = Record<string, unknown[]>;
export type Edit = (data: Data) => void;
export const pr =
  (fields: Obj): Edit =>
  (d) =>
    void Object.assign(d[PR]![0] as Obj, fields);
export const both =
  (...edits: Edit[]): Edit =>
  (d) =>
    edits.forEach((edit) => edit(d));
const rules = (d: Data) => d[RULES]![0] as { type: string; parameters: Obj }[];
export const approvals =
  (count: number): Edit =>
  (d) =>
    void (rules(d)[1]!.parameters.required_approving_review_count = count);
/** Reviews as `login:STATE`, with an optional `:association` (default `MEMBER`). */
export const reviews =
  (...list: string[]): Edit =>
  (d) =>
    void (d["repos/o/r/pulls/7/reviews"] = [
      list.map((s) => {
        const [login, state, author_association = "MEMBER"] = s.split(":");
        return { user: { login }, state, author_association };
      }),
    ]);

/** A check run; a higher `id` is a newer run. */
export const check = (id: number, conclusion: string | null, name = "lint", app = 15368) => ({
  id,
  name,
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  started_at: new Date(Date.UTC(2026, 11, 23, 11, 0, id)).toISOString(),
  app: { id: app },
});
type Run = ReturnType<typeof check>;
export const runPages =
  (...pages: Run[][]): Edit =>
  (d) =>
    void (d[RUNS] = pages.map((check_runs) => ({ total_count: pages.flat().length, check_runs })));
export const required = check(1, "success", "build");
export const runs = (...list: Run[]) => runPages([required, ...list]);
export const full = Array.from({ length: 100 }, (_, i) => check(i + 10, "success", `job-${i}`));
export const status =
  (state: string, context: string): Edit =>
  (d) =>
    void (d[STATUS] = [{ state, total_count: 1, statuses: [{ context, state }] }]);

const base = { ref: "release", repo: { full_name: "o/r", default_branch: "main" } };
const fork = { ref: "feature", sha, repo: { full_name: "x/r", default_branch: "main" } };
export const otherBase = pr({ base });
export const fromFork = pr({ head: fork });
export const fromDeletedFork = pr({ head: { ...fork, repo: null } });
export const byBot = pr({ user: { login: "app[bot]", type: "Bot" } });
export const noQueue: Edit = (d) => void rules(d).shift();
