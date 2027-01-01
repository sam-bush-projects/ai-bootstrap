// Scenarios of the verdict of `scripts/eval-requests.mjs`, and its one extra run. See README.md.
import { byHand, issue, maker, MIN, MODEL } from "./requests.mjs";

/** An earlier test in which both tasks passed, dear and slow enough that no total is 50% higher.
 * @type {Parameters<typeof byHand>[5]} */
const PASSED = { demo: [2, 0, 0, [], 3, 0.5, 10], again: [2, 0, 0, [], 3, 0.5, 10] };

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function verdictScenarios(root, env) {
  const make = maker(root, env);
  /** `demo` fails its run: its review, then `again`'s run and review. Then `more` sessions. */
  const steps = (/** @type {string[]} */ ...more) => [
    "wrong",
    "tinker",
    "tinker",
    "tinker",
    ...more,
  ];
  /** A request for a newer version than one in which both tasks passed. */
  const after = (/** @type {string} */ name, /** @type {string[]} */ sessions) => {
    const at = make(name, [issue(1, { state: "closed" }), issue(5)], sessions);
    at.move(".claude/rules/a.md");
    byHand(at, 1, at.first, Date.now(), { runs: [MODEL] }, PASSED);
    return at;
  };

  const worse = () => after("twice", steps("wrong", "tinker")).pass();
  /** The extra run passes, and then a newer version is tested. */
  const luck = async () => {
    const four = ["tinker", "tinker", "tinker", "tinker"];
    const at = after("luck", steps("tinker", "tinker", ...four));
    const ran = await at.pass();
    at.move(".claude/rules/a.md", "later");
    at.open(6);
    return { ran, next: await at.pass() };
  };
  /** A usage limit in the extra run. */
  const limited = async () => {
    const at = after("limited", steps("limit", "wrong", "tinker"));
    const failed = await at.pass();
    return { failed, ran: await at.pass(31 * MIN) };
  };
  /** A failing task in the first test there is. */
  const first = () => make("first", [issue(5)], steps()).pass();

  const [twice, once, cut, alone] = await Promise.all([worse(), luck(), limited(), first()]);
  return { worse: twice, luck: once, limited: cut, first: alone };
}
