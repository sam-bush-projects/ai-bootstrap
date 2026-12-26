// Judges the verdict lines in a PR description, for `review-verdicts --check`
// (docs/specs/review-verdicts.md). Pure: no git, no env. A problem never quotes the description,
// which anyone who can edit the PR controls.

// A verdict word ends at the end of the line or at `,`, `.` or `;`: `passed` is not `pass`.
const PASS = /^pass(?:$|[,.;])/;
const NOT_NEEDED = /^not needed(?:$|[,.;])/;
const NOT_RUN = /^not run:\s*[^\s<]/;
const ACCEPTED = /^accepted by\s+[^:\s<][^:]*:\s*[^\s<]/;
// Quotes, spaces and Markdown around a word: `NAME`, "NAME", **NAME**.
const AROUND = "[^\\p{L}\\p{N}:<]*";
const WORD_END = "(?!_*[\\p{L}\\p{N}])";
// What the template and open-pr leave to fill in; no verdict passes with one left. Elsewhere in a
// verdict, NAME and FINDING are ordinary words. A finding or reason may start with a quoted tag,
// but not be only that.
const PLACEHOLDER = new RegExp(
  [
    "<(?:n|reason|name|finding)>",
    `\\baccepted by${AROUND}(?:<|NAME${WORD_END})`,
    `:${AROUND}FINDING${WORD_END}`,
    `^(?:not run|accepted by[^:]*):${AROUND}<[^<>]*>${AROUND}$`,
  ].join("|"),
  "u",
);

// What can sit between the letters and signs of a name, written in any case: `**Security review**:`,
// `Secur**ity** review :`, `<b>Security review</b>:`. The search allows tags instead of removing
// them first: CodeQL reads the removal as an incomplete HTML sanitizer.
const GAP = "(?:[\\s*_`~\\\\]|</?[a-z][^<>]*>)*";

const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM = /^(?<mark> {0,3}(?:[-*+]|(?<number>\d{1,9})[.)]))(?<gap> *)(?<rest>.*)$/;
// The start of a code block. Later backticks make it inline code.
const FENCE = /^ {0,3}(?<fence>`{3,}(?!.*`)|~{3,})/;
// The names in the GitHub Flavored Markdown spec; `search` is only in newer CommonMark.
const TAG_NAMES =
  "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|" +
  "dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|" +
  "hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|" +
  "section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
// Only spaces: tabs are expanded, and Markdown reads a no-break space as text.
const BLANK = /^ *$/;
/**
 * What starts a block of HTML, and what is on its last line. Markdown is not read inside one.
 * @type {[start: RegExp, end: RegExp][]}
 */
const HTML_BLOCKS = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:[ \v\f>]|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<![A-Z]/, />/],
  [/^ {0,3}<!\[CDATA\[/i, /\]\]>/],
  [new RegExp(`^ {0,3}</?(?:${TAG_NAMES})(?:[ \\v\\f]|/?>|$)`, "i"), BLANK],
];
// Any other tag alone on its line starts one too, up to a blank line, but not in a paragraph.
const LONE_TAG =
  /^ {0,3}<(?:\/[a-z][a-z\d-]*[ \v\f]*|[a-z][a-z\d-]*(?:[ \v\f]+[a-z_:][\w:.-]*(?:[ \v\f]*=[ \v\f]*(?:[^ \v\f"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \v\f]*\/?)>[ \v\f]*$/i;
// `---`, `* * *`: a line across the page, not list items.
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const HEADING = /^ {0,3}#{1,6}(?: |$)/;
// Right under a paragraph, this makes it a heading.
const UNDERLINE = /^ {0,3}(?:=+|-+) *$/;
const INLINE_CODE_OR_COMMENT = /(?<!`)(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)|<!--/g;

/**
 * The line with each tab as the spaces up to the next tab stop.
 * @param {string} line
 */
const expandTabs = (line) =>
  line
    .split("\t")
    .map((text, i, all) => (i < all.length - 1 ? text.padEnd(4 * (text.length >> 2) + 4) : text))
    .join("");

// Where a `<!--` may be part of a tag instead of a comment: after a `<` with no `>`, or after a
// quote, which can hold a `>`.
const MAYBE_IN_TAG = /["']|<[^>]*$/;

/**
 * The text without its comments, and whether the last one is still open. In Markdown, comment marks
 * in inline code are text, and a comment that does not end on its line is too. In HTML neither is,
 * but marks that may be part of a tag are kept as text, so that no line after them is missed.
 * @param {string} text
 * @param {string | undefined} html The text of the HTML block before this one; undefined in Markdown.
 */
function withoutComments(text, html) {
  let shown = "";
  let from = 0;
  for (const { 0: mark, index } of text.matchAll(
    html === undefined ? INLINE_CODE_OR_COMMENT : /<!--/g,
  )) {
    if (mark !== "<!--" || index < from) continue;
    if (html !== undefined && MAYBE_IN_TAG.test(html + shown + text.slice(from, index))) continue;
    // From the first `-`: `<!-->` is a whole comment.
    const end = text.indexOf("-->", index + 2);
    if (end < 0 && html !== undefined)
      return { shown: shown + text.slice(from, index), open: true };
    if (end < 0) break;
    shown += text.slice(from, index);
    from = end + 3;
  }
  return { shown: shown + text.slice(from), open: false };
}

/**
 * What a line's text sits in, outermost first: `QUOTED` for a quote, or for a list item how far its
 * text is indented.
 * @typedef {number[]} Containers
 */
const QUOTED = 0;

/**
 * How many of the open containers the line is still in, and its text inside them.
 * @param {string} line
 * @param {Containers} containers
 * @param {boolean} empty Whether the last one is a list item that has no text yet.
 */
function continued(line, containers, empty) {
  let text = line;
  let depth = 0;
  for (const width of containers) {
    const indented = text.length >= width && BLANK.test(text.slice(0, width));
    // A blank line stays in a list item with text, whatever its indent.
    const blank = BLANK.test(text) && !(empty && depth === containers.length - 1);
    const inside = width === QUOTED ? QUOTE.test(text) : indented || blank;
    if (!inside) break;
    text = width === QUOTED ? text.replace(QUOTE, "") : text.slice(width);
    depth++;
  }
  return { text, depth };
}

/**
 * How far the text of the list item that starts here is indented; undefined if none starts.
 * @param {string} text
 * @param {boolean} paragraph Whether the text comes right under a paragraph.
 */
function listItem(text, paragraph) {
  if (RULE.test(text) || (paragraph && UNDERLINE.test(text))) return undefined;
  const { mark = "", number = "1", gap = "", rest = "" } = LIST_ITEM.exec(text)?.groups ?? {};
  if (!mark || (rest && !gap)) return undefined;
  // Only an item with text, numbered 1 if at all, can end a paragraph.
  if (paragraph && (!rest || Number(number) !== 1)) return undefined;
  // From five spaces on, the item's text is a code block that starts after the first.
  return mark.length + (rest && gap.length < 5 ? gap.length : 1);
}

/**
 * What ends the block of HTML that starts here; undefined if none starts.
 * @param {string} text
 * @param {boolean} paragraph Whether the text comes right under a paragraph.
 */
function htmlEnd(text, paragraph) {
  const end = HTML_BLOCKS.find(([start]) => start.test(text))?.[1];
  return end ?? (!paragraph && LONE_TAG.test(text) ? BLANK : undefined);
}

/**
 * The containers that start on the line, and the text inside them.
 * @param {string} line
 * @param {boolean} paragraph Whether the line comes right under a paragraph.
 */
function started(line, paragraph) {
  /** @type {Containers} */
  const containers = [];
  let text = line;
  for (;;) {
    const quote = QUOTE.exec(text)?.[0];
    const width = quote ? quote.length : listItem(text, paragraph && containers.length === 0);
    if (width === undefined) return { containers, text };
    containers.push(quote ? QUOTED : width);
    text = text.slice(width);
  }
}

/**
 * The lines of the Commands run section that GitHub shows as text: no comments, no code blocks.
 * @param {string} body
 */
function commandsRun(body) {
  /** @type {string[]} */
  const lines = [];
  let inside = false;
  /** Whether GitHub hides the text up to the next `-->`. */
  let comment = false;
  /**
   * What ends the open block of HTML, which also ends with its container.
   * @type {RegExp | undefined}
   */
  let html;
  /** The text of that block so far, without its comments. */
  let block = "";
  /** @type {Containers} */
  let containers = [];
  /** Whether the last container is a list item that has no text yet. */
  let empty = false;
  /** The fence of the open code block. */
  let fence = "";
  /** Whether the last line was a paragraph's, so that this one can go on with it. */
  let paragraph = false;
  for (const raw of body.split(/\r?\n/)) {
    let line = expandTabs(raw);
    let { text, depth } = continued(line, containers, empty);
    const same = depth === containers.length;
    empty &&= same && BLANK.test(text);
    let code = same && fence !== "";
    if (!same) html = undefined;
    if (code) {
      const mark = text.trim();
      const closes =
        !/^ {4}/.test(text) && mark.startsWith(fence) && !mark.replaceAll(fence.charAt(0), "");
      if (closes) fence = "";
    } else if (!html) {
      const below = paragraph && same;
      const start = started(text, below);
      text = start.text;
      fence = FENCE.exec(text)?.groups?.fence ?? "";
      code = fence !== "";
      empty ||= Boolean(start.containers.at(-1)) && BLANK.test(text);
      const under = paragraph && start.containers.length === 0;
      html = code ? undefined : htmlEnd(text, under && same);
      block = "";
      paragraph =
        !BLANK.test(text) &&
        !code &&
        !html &&
        !HEADING.test(text) &&
        !RULE.test(text) &&
        !(below && UNDERLINE.test(text)) &&
        (under || !/^ {4}/.test(text));
      // A paragraph goes on without the marks of its quotes and list items.
      if (!(under && paragraph)) containers = [...containers.slice(0, depth), ...start.containers];
    }
    if (comment) {
      const end = line.indexOf("-->");
      if (end >= 0) ({ shown: line, open: comment } = withoutComments(line.slice(end + 3), block));
      else line = "";
      if (html) block += `${line}\n`;
    } else if (code) {
      line = "";
    } else {
      const before = line.slice(0, line.length - text.length);
      const { shown, open } = withoutComments(text, html && block);
      line = before + shown;
      comment = open;
      if (html) block += `${shown}\n`;
    }
    const heading = html ? null : /^##? +(.*?)\s*$/.exec(line);
    if (heading) inside = heading[1] === "Commands run";
    else if (inside) lines.push(line);
    // The rest of the line that ends a block of HTML is HTML too.
    if (html?.test(text)) html = undefined;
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
   * The verdict on the one `- ` line that starts with `name`, or "" if it still has a placeholder.
   * A problem if there is none, or if more than one line has the name anywhere, in any Markdown or
   * case: the lines may contradict.
   * @param {string} name
   */
  const verdict = (name) => {
    const start = `- ${name}`;
    const signs = (name.match(/\S/g) ?? []).map((sign) => sign.replace(/\W/, "\\$&"));
    const named = new RegExp(signs.join(GAP), "i");
    const found = lines.filter((line) => named.test(line));
    if (found.length === 1 && found[0]?.startsWith(start)) {
      const said = found[0].slice(start.length).trim();
      return PLACEHOLDER.test(said) ? "" : said;
    }
    const count = found.length > 1 ? `more than one "${name}" line` : `no line starting "${start}"`;
    problems.push(`Commands run has ${count}`);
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
