import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkContextBudget } from "../src/context-budget.js";
import { parseFrontmatter, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const SKILL = ".claude/skills/diagnose-bug/SKILL.md";
const WRITE_SPEC = ".claude/skills/write-spec/SKILL.md";
const REVIEWER = ".claude/agents/reviewer.md";
const SPECS_README = "docs/specs/README.md";
const DATED_LINE = /Bug fix, no criterion changed/;
const LIMIT = "Failed bug fixes before asking a human";
const OPEN_PR = ".claude/skills/open-pr/SKILL.md";
const PR_TEMPLATE = ".github/pull_request_template.md";

/** A repo file's text, or "" when the file does not exist. */
function read(path: string): string {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
}

/** The skill's text. Fails the test when the file does not exist. */
function skill(): string {
  const text = read(SKILL);
  expect(text, `${SKILL} exists`).not.toBe("");
  return text;
}

/** The sentences (or lines, or table-row parts) of `text`. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+|\n/);
}

/** True when one sentence of `text` matches every pattern. */
function sentenceWith(text: string, ...patterns: RegExp[]): boolean {
  return sentences(text).some((s) => patterns.every((p) => p.test(s)));
}

/** The numbered items of a skill's Steps (this skill's by default), in file order. */
function steps(text = skill()): string[] {
  return sectionText(text, "Steps")
    .split(/^(?=\d+\. )/m)
    .filter((s) => /^\d+\. /.test(s));
}

/** Step `n` of a skill (this skill by default), or "" when there is none. */
function step(n: number, text = skill()): string {
  return steps(text).find((s) => s.startsWith(`${n}. `)) ?? "";
}

/** The `Cause:` and `Bug test:` lines of a PR body's Commands run, marked as for bug fixes. */
function expectBugLines(body: string, name: string): void {
  const section = sectionText(body, "Commands run");
  const forms: Array<[string, RegExp[]]> = [
    ["Cause:", [/\bconfirmed by\b/i]],
    ["Bug test:", [/\bfail\w* before\b/i, /\bpass\w* after\b/i, /\bnone\b/i]],
  ];
  // Either each line says it is for bug fixes, or one sentence says so for both.
  const both = sentenceWith(section, /Cause:/, /Bug test:/, /\bbug.?fix/i);
  for (const [label, patterns] of forms) {
    const line = section.split("\n").find((l) => l.startsWith(`- ${label}`)) ?? "";
    expect(line, `${name}: Commands run has a "${label}" line`).not.toBe("");
    for (const p of patterns) expect(line, `${name}: the "${label}" line`).toMatch(p);
    expect(both || /\bbug.?fix/i.test(line), `${name}: "${label}" is only for bug fixes`).toBe(
      true,
    );
  }
}

describe("diagnose-bug", () => {
  it("AC-2: the skill's Steps are the eight steps, numbered and in order", () => {
    const titles: RegExp[] = [
      /\breproduce\b/i,
      /\bnarrow\b/i,
      /\bcause\b/i,
      /\broute\b/i,
      /\btest\b/i,
      /\bfix\b.*\bcause\b/i,
      /\bclean/i,
      /open-pr/,
    ];
    const found = steps();
    expect(
      found.map((s) => Number.parseInt(s, 10)),
      "Steps are numbered 1 to 8",
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    titles.forEach((title, i) => {
      // The step's first sentence is its title.
      const first = sentences((found[i] ?? "").replace(/^\d+\. /, ""))[0] ?? "";
      expect(first, `step ${i + 1} title`).toMatch(title);
    });
  });

  it("AC-2: no fix starts before a command reproduces the bug", () => {
    expect(
      sentenceWith(
        step(1),
        /\b(no|never|not)\b/i,
        /\bfix/i,
        /\b(before|until)\b/i,
        /\bcommand\b|\breproduc/i,
      ),
      "step 1 forbids a fix before the command exists",
    ).toBe(true);
  });

  it("AC-2: a known cause skips only steps 2 and 3, and alone does not start the skill", () => {
    expect(
      sentenceWith(
        skill(),
        /\bcause\b/i,
        /\b(known|clear|obvious)\b/i,
        /\bskips?\b/i,
        /\bonly\b/i,
        /\b2 and 3\b/,
      ),
      "a known cause skips only steps 2 and 3",
    ).toBe(true);
    const description = String(parseFrontmatter(skill()).data.description ?? "");
    expect(description, "description says to use it when the cause is unknown").toMatch(
      /\bunknown\b|\bnot known\b|\bnobody knows\b/i,
    );
  });

  it("AC-2: causes are tested one at a time, the test comes before the fix, and the first command runs again", () => {
    expect(
      sentenceWith(step(3), /\btest/i, /\bone at a time\b/i),
      "step 3 tests the causes one at a time",
    ).toBe(true);
    expect(
      sentenceWith(step(5), /\btest\b/i, /\bfirst\b|\bbefore (the|any|a) fix\b/i),
      "step 5 writes the test before the fix",
    ).toBe(true);
    expect(
      sentenceWith(step(6), /\brun/i, /\bcommand\b/i, /\bstep 1\b|\bfirst command\b/i),
      "step 6 runs the step 1 command again",
    ).toBe(true);
  });

  it("AC-3: the skill stops and asks when it can't reproduce, after 2 failed fixes, and for a migration, a guardrail or the cap", () => {
    const stop = sectionText(skill(), "Stop and report if");
    expect(
      sentenceWith(stop, /\b(can't|cannot|can not|unable to|no command)\b/i, /\breproduc/i),
      "stops when it can't reproduce the bug",
    ).toBe(true);
    expect(stop, "stops after 2 failed fixes").toMatch(/\b2 failed fixes\b/i);
    expect(stop, "stops for a migration").toMatch(/\bmigration\b/i);
    expect(stop, "stops for a weakened guardrail").toMatch(
      /\bweaken\w*\b[^.\n]*\bguardrail|\bguardrail\w*\b[^.\n]*\bweaken/i,
    );
    expect(stop, "stops when over the cap").toMatch(/\bover\b[^.\n]*\bcap\b/i);
    expect(stop, "it asks, too").toMatch(/\bask/i);
    expect(
      sentenceWith(step(4), /\bask/i, /\bmigration\b/i, /\bguardrail/i, /\bcap\b/i),
      "step 4 routes these three to asking the human",
    ).toBe(true);
  });

  it("AC-3: the skill undoes each failed fix and reports the ruled-out causes", () => {
    const undo = sentences(skill()).filter(
      (s) => /\b(undo|undone|revert)/i.test(s) && /\b(each|every)\b[^.]*\bfail/i.test(s),
    );
    expect(undo, "a sentence undoes each failed fix").not.toEqual([]);
    expect(
      undo.filter((s) => /\b(not|never|don't)\b/i.test(s)),
      "the undo rule is not negated",
    ).toEqual([]);
    const report = `${sectionText(skill(), "Stop and report if")}\n${sectionText(skill(), "Report")}`;
    expect(report, "reports the causes it ruled out").toMatch(
      /\bcauses?\b[^.\n]*\bruled[- ]out\b|\bruled[- ]out\b[^.\n]*\bcauses?\b/i,
    );
  });

  it(`AC-3: the AGENTS.md Limits row "${LIMIT}" says 2 and names the skill's file`, () => {
    const row = tableUnder(read("AGENTS.md"), "Limits").find((r) => r.Limit === LIMIT);
    expect(row, `Limits has a "${LIMIT}" row`).toBeDefined();
    expect(row?.Value).toBe("2");
    expect(row?.["Set in"]).toContain(SKILL);
    expect(skill(), "the skill sets the cap").toMatch(/\b2 failed fixes\b/i);
  });

  it("AC-3: the skill's Never forbids shipping a guess, weakening a test, showing secrets and touching production", () => {
    const never = sectionText(skill(), "Never");
    const rules: Array<[string, RegExp[]]> = [
      ["ship a guess", [/\b(ship|commit|push)/i, /\bguess/i]],
      ["weaken a test", [/\bweaken/i, /\btests?\b/i]],
      ["show secrets", [/\b(show|quote|print|paste|copy|include|expose)/i, /\bsecrets?\b/i]],
      ["touch production", [/\btouch/i, /\bproduction\b/i]],
    ];
    for (const [rule, patterns] of rules) {
      expect(sentenceWith(never, ...patterns), `Never: ${rule}`).toBe(true);
    }
  });

  it("AC-4: the skill, write-spec, the specs README and AGENTS.md say a fix restoring a criterion needs no new spec", () => {
    skill();
    const texts: Array<[string, string]> = [
      [SKILL, read(SKILL)],
      [WRITE_SPEC, read(WRITE_SPEC)],
      [SPECS_README, read(SPECS_README)],
      ["AGENTS.md Boundaries", sectionText(read("AGENTS.md"), "Boundaries")],
    ];
    for (const [name, text] of texts) {
      expect(
        sentenceWith(
          text,
          /\brestor/i,
          /\bcriteri/i,
          /\bapproved\b/i,
          /\bno new spec\b|\bwithout a new spec\b/i,
        ),
        `${name} says a restoring fix needs no new spec`,
      ).toBe(true);
    }
  });

  it("AC-4: the skill and write-spec send a fix that changes what was agreed, or that no spec covers, to write-spec", () => {
    const rule = [
      /\bchang/i,
      /\bagreed\b/i,
      /\bno( approved)? spec\b[^.]*\bcover|\bnot covered\b|\buncovered\b/i,
    ];
    expect(sentenceWith(skill(), ...rule, /write-spec/), "the skill sends it to write-spec").toBe(
      true,
    );
    expect(
      sentenceWith(read(WRITE_SPEC), ...rule, /\bneeds a spec\b/i),
      "write-spec says it needs a spec",
    ).toBe(true);
  });

  it("AC-4: the skill adds the dated line to the spec's Decisions, and none for a red check on an open slice PR", () => {
    expect(
      sentenceWith(skill(), DATED_LINE, /\bdated?\b/i, /\bDecisions\b/),
      "the skill adds the dated line under Decisions",
    ).toBe(true);
    expect(skill(), "a fix no test can show ends the line with the reason").toMatch(/no test: </);
    // A paragraph is one line, and the rule may take two of its sentences.
    const redCheck = skill()
      .split("\n")
      .filter((l) => /\bred check\b/i.test(l) && /\bslice\b/i.test(l));
    expect(redCheck.join("\n"), "a red check on an open slice PR adds no dated line").toMatch(
      /\b(adds? no|no dated|not add|never adds?)\b[^.\n]*\bline\b/i,
    );
  });

  it("AC-4: the reviewer accepts an implemented spec for a bug fix", () => {
    expect(
      sentenceWith(read(REVIEWER), /\bimplemented\b/, /\bbug fix|\bdated line\b/i),
      "the reviewer accepts an implemented spec for a bug fix",
    ).toBe(true);
    const stop = sectionText(read(REVIEWER), "Stop and report if");
    expect(
      sentenceWith(stop, /\bapproved\b/, /\bimplemented\b/),
      "the reviewer's Stop rule no longer rejects an implemented spec",
    ).toBe(true);
  });

  it("AC-4: the reviewer checks a fix with the dated line against its criterion, and any other red-check fix against the whole slice", () => {
    const reviewer = read(REVIEWER);
    expect(
      sentenceWith(reviewer, DATED_LINE, /\bcriteri/i, /\brestor/i),
      "with the dated line: check against the restored criterion",
    ).toBe(true);
    const whole = sentences(reviewer).filter(
      (s) =>
        /\bwhole slice\b/i.test(s) &&
        /\bwithout\b|\bno (such|dated) line\b|\bred check\b|\botherwise\b/i.test(s) &&
        !/\bnot (a|the|against the) whole slice\b/i.test(s),
    );
    expect(whole, "without the line: check the whole slice").not.toEqual([]);
  });

  it("AC-4: the specs README says a fix made without the skill needs a command or test that fails before it", () => {
    expect(
      sentenceWith(
        read(SPECS_README),
        /\b(without|not using|does not use)\b[^.]*(\bskill\b|diagnose-bug)/i,
        /\bcommand\b/i,
        /\btest\b/i,
        /\bfails?\b[^.]*\bbefore\b/i,
        /\bpass(es)?\b[^.]*\bafter\b/i,
      ),
      "README states the fail-before, pass-after rule",
    ).toBe(true);
  });

  it("AC-4: AGENTS.md still asks for the human's ask for other work with no spec, and stays within its size limit", () => {
    // Guards on existing behaviour: these two pass before the change.
    const agents = read("AGENTS.md");
    expect(
      sentenceWith(
        sectionText(agents, "Boundaries"),
        /\bno approved spec\b/i,
        /\bonly when the human asks\b/i,
      ),
      "other work with no approved spec needs the human's ask",
    ).toBe(true);
    expect(checkContextBudget(repoRoot)).toEqual([]);
    // With them, the new rule: the size check counts once the rule is in.
    expect(sectionText(agents, "Boundaries"), "Boundaries has the bug-fix rule").toMatch(
      /\bno new spec\b|\bwithout a new spec\b/i,
    );
  });

  it("AC-5: open-pr sends a red check with an unknown cause to diagnose-bug", () => {
    const openPr = read(OPEN_PR);
    for (const n of [10, 11]) {
      expect(
        sentenceWith(
          step(n, openPr),
          /\b(red|fail\w*)\b/i,
          /\bcheck\b/i,
          /\b(unknown|unclear|not known|not clear|nobody knows)\b/i,
          /diagnose-bug/,
        ),
        `open-pr step ${n} sends it to the skill`,
      ).toBe(true);
    }
  });

  it("AC-5: open-pr keeps its 2 CI fix rounds", () => {
    // Guard on existing behaviour: this passes before the change.
    expect(sentenceWith(step(11, read(OPEN_PR)), /\bstop after 2 CI fix rounds\b/i)).toBe(true);
  });

  it("AC-5: open-pr's PR body and the PR template have the Cause and Bug test lines, for bug fixes", () => {
    // The body sits in a heredoc indented under step 8.
    expectBugLines(step(8, read(OPEN_PR)).replace(/^ {3}/gm, ""), "open-pr step 8");
    expectBugLines(read(PR_TEMPLATE), "PR template");
  });

  it("AC-5: open-pr fixes a bug fix's findings in its own session, and counts the request as the ask", () => {
    const openPr = read(OPEN_PR);
    expect(
      sentenceWith(
        step(2, openPr),
        /\bbug.?fix/i,
        /\bfindings?\b|\bthem\b/i,
        /\b(own|this|same) session\b/i,
      ),
      "step 2: a bug fix's findings are fixed in its own session",
    ).toBe(true);
    const asks = [/\bbug\b/i, /\bfix/i, /\b(request\w*|ask\w*)\b/i];
    const opening = openPr.split(/^# open-pr$/m)[1]?.split(/^## /m)[0] ?? "";
    expect(
      sentenceWith(
        opening,
        ...asks,
        /\b(covers?|counts?|so does|includ\w*|is (the|their|an?) ask)\b/i,
      ),
      "the opening counts a request to fix a bug as the ask",
    ).toBe(true);
    const neverRule =
      sectionText(openPr, "Never")
        .split("\n")
        .find((l) => l.startsWith("- Never commit, push or open a PR")) ?? "";
    expect(
      sentenceWith(neverRule, ...asks),
      "the commit-and-push Never rule counts a request to fix a bug as the ask",
    ).toBe(true);
  });

  it("AC-5: docs/models.md names the skill in the unexplained-bug row", () => {
    const row = read("docs/models.md")
      .split("\n")
      .find((l) => l.startsWith("|") && /\bbug nobody has explained\b/i.test(l));
    expect(row, "the unexplained-bug row").toContain("diagnose-bug");
  });

  it("AC-5: the bootstrap prompt's skill list has diagnose-bug", () => {
    const layer = read("docs/harness-bootstrap-prompt.md")
      .split(/^### Layer 6: Skills\b/m)[1]
      ?.split(/^### /m)[0];
    expect(layer, "Layer 6 lists the skill").toMatch(/^ *- `diagnose-bug`: \S/m);
  });
});
