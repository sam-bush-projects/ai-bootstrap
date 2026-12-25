// Judges the verdict lines in a PR description, for `review-verdicts --check`. Pure: no git, no
// env. A problem never quotes the description, which anyone who can edit the PR controls.

/** A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`. */
const PASS = /^pass([,.;](?!.*<n>)|$)/;
const NOT_NEEDED = /^not needed([,.;]|$)/;
// A copied `<n>`, `<reason>`, `<name>` or `<finding>` is still a placeholder.
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+(?!NAME:)[^:\s<][^:]*:\s*[^\s<]/;

/**
 * The lines of the Commands run section, without HTML comments, which GitHub does not show.
 * @param {string} body
 * @returns {string[]}
 */
function commandsRun(body) {
  const lines = body.replace(/<!--[\s\S]*?(-->|$)/g, "").split(/\r?\n/);
  let inside = false;
  let fenced = false;
  return lines.filter((line) => {
    // A `# comment` in a code block is not a heading.
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    return inside && !fenced && !heading;
  });
}

/**
 * What is wrong with the description's verdicts; empty when they pass.
 * @param {string} body The PR description.
 * @param {string[]} changed Every changed file.
 * @param {string[]} sensitive The changed files that need a security review, safe to print.
 * @returns {string[]}
 */
export function verdictProblems(body, changed, sensitive) {
  const lines = commandsRun(body);
  /** @type {string[]} */
  const problems = [];
  /**
   * The verdict on the one line that starts with `name`; a problem if there is not exactly one.
   * @param {string} name
   */
  const verdict = (name) => {
    const start = `- ${name}`;
    const found = lines.filter((line) => line.startsWith(start));
    if (found.length === 1) return found[0]?.slice(start.length).trim();
    const count = found.length === 0 ? "no" : "more than one";
    problems.push(`Commands run has ${count} "${name}" line`);
    return undefined;
  };

  const reviewer = verdict("Reviewer (in session):");
  const docsOnly = changed.every((path) => path.startsWith("docs/") && path.endsWith(".md"));
  if (reviewer !== undefined && !PASS.test(reviewer) && !(docsOnly && NOT_RUN.test(reviewer))) {
    problems.push(
      '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/',
    );
  }

  const security = verdict("Security review:");
  if (security === undefined || PASS.test(security) || ACCEPTED.test(security)) return problems;
  if (!NOT_NEEDED.test(security)) {
    problems.push(
      '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed"',
    );
  } else if (sensitive.length > 0) {
    problems.push(
      `"Security review:" says "not needed", but these need a security review: ${sensitive.join(", ")}`,
    );
  }
  return problems;
}
