// Judges the verdict lines in a PR description, for `review-verdicts --check`. Pure: no git, no
// env. A problem never quotes the description, which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
const PASS = /^pass([,.;]|$)/;
const NOT_NEEDED = /^not needed([,.;]|$)/;
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+(?!NAME:)[^:\s<][^:]*:\s*[^\s<]/;
// What the template leaves to fill in; no verdict passes with one left.
const PLACEHOLDER = /<(n|reason|name|finding)>/;

// A code fence, also after a bullet. Backticks later on the line make it inline code.
const FENCE = /^(\s*(?:[-*+]|\d+[.)])\s+)?\s*(`{3,}(?!.*`)|~{3,})/;

/**
 * The line without each part that starts with `open` and ends with `close`. Scans instead of
 * using a regex, which CodeQL reports as incomplete HTML sanitization.
 * @param {string} line
 * @param {string} open
 * @param {string} close
 * @returns {string}
 */
function without(line, open, close) {
  let kept = "";
  let at = 0;
  for (;;) {
    const start = line.indexOf(open, at);
    const end = start < 0 ? -1 : line.indexOf(close, start + open.length);
    if (end < 0) return kept + line.slice(at);
    kept += line.slice(at, start);
    at = end + close.length;
  }
}

/**
 * The line in lower case, without the emphasis, code marks and HTML tags that can sit inside a
 * name: `**Security review**:`.
 * @param {string} line
 */
const plain = (line) => without(line, "<", ">").replace(/[*_`]/g, "").toLowerCase();

/**
 * The lines of the Commands run section that GitHub shows as text: no comments, no code blocks.
 * @param {string} body
 * @returns {string[]}
 */
function commandsRun(body) {
  /** @type {string[]} */
  const lines = [];
  let inside = false;
  let comment = false;
  let fence = "";
  let item = 0; // The indent of the list item that holds the fence.
  for (let line of body.split(/\r?\n/)) {
    // A fence in a list item also ends where the item does.
    if (fence && line.trim() !== "" && line.search(/\S/) < item) fence = "";
    if (fence) {
      const mark = line.trim();
      // Closed by a line of the same character only, at least as long.
      if (mark.startsWith(fence) && mark.replaceAll(fence.charAt(0), "") === "") fence = "";
      continue;
    }
    if (comment) {
      const end = line.indexOf("-->");
      if (end < 0) continue;
      line = line.slice(end + 3);
    } else {
      const opened = FENCE.exec(line);
      fence = opened?.[2] ?? "";
      item = opened?.[1]?.length ?? 0;
      if (fence) continue;
    }
    line = without(line, "<!--", "-->");
    // Only a `<!--` that starts a line hides the lines after it.
    comment = /^ {0,3}<!--/.test(line);
    if (comment) continue;
    const heading = /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    else if (inside) lines.push(line);
  }
  return lines;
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
   * The verdict on the one `- ` line that starts with `name`, "" if a placeholder is left. A problem if there is none, or if
   * more than one line has the name anywhere, in any Markdown or case: the lines may contradict.
   * @param {string} name
   */
  const verdict = (name) => {
    const start = `- ${name}`;
    const found = lines.filter((line) => plain(line).includes(name.toLowerCase()));
    if (found.length === 1 && found[0]?.startsWith(start)) {
      const said = found[0].slice(start.length).trim();
      return PLACEHOLDER.test(said) ? "" : said;
    }
    const count = found.length > 1 ? "more than one" : "no";
    problems.push(`Commands run has ${count} "${name}" line`);
    return undefined;
  };

  const reviewer = verdict("Reviewer (in session):");
  const docsOnly = changed.every((path) => path.startsWith("docs/") && path.endsWith(".md"));
  if (reviewer !== undefined && !PASS.test(reviewer) && !(docsOnly && NOT_RUN.test(reviewer))) {
    problems.push(
      '"Reviewer (in session):" must say "pass", or "not run: <reason>" when every changed file is Markdown under docs/, with no placeholder left',
    );
  }

  const security = verdict("Security review:");
  if (security === undefined || PASS.test(security) || ACCEPTED.test(security)) return problems;
  if (!NOT_NEEDED.test(security)) {
    problems.push(
      '"Security review:" must say "pass", "accepted by <name>: <finding>" or "not needed", with no placeholder left',
    );
  } else if (sensitive.length > 0) {
    problems.push(
      `"Security review:" says "not needed", but these need a security review: ${sensitive.join(", ")}`,
    );
  }
  return problems;
}
