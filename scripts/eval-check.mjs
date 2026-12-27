// Proves that a task can tell a right build from no build (docs/specs/harness-eval.md).
import { join } from "node:path";
import { exec, install, makeCopy, withTemp } from "./eval-copy.mjs";
import { hiddenTests, layOut } from "./eval-grade.mjs";

/** Why the task is not valid, or nothing. @type {(bare: string, task: import("./eval-copy.mjs").Task) => string | undefined} */
export function checkTask(bare, task) {
  return withTemp((temp) => {
    for (const setup of ["harness", "plain"]) {
      const copy = join(temp, setup);
      makeCopy(bare, copy, task, setup);
      const { status, stdout, stderr } = exec(copy, "pnpm", ["check"]);
      const last = `${stdout}${stderr}`.trim().split("\n").at(-1);
      if (status !== 0) return `pnpm check fails on the ${setup} copy: ${last}`;
    }
    const [early] = hiddenTests(bare, join(temp, "plain"), task).passed;
    if (early) return `passes on the starting commit: ${early}`;
    const merged = layOut(bare, join(temp, "merged"), task.merged, task.spec);
    install(merged, false);
    const [broken] = hiddenTests(bare, merged, task).failed;
    return broken && `fails on the merged commit: ${broken}`;
  });
}
