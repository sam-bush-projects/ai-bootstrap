// Fake `gh` for `eval-requests.mjs`. Usage: gh.mjs <state folder> <gh arguments>. See README.md.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** @typedef {{ number: number, title: string, state: string, labels: { name: string }[],
 *   created_at: string, html_url: string, pull_request?: object }} Issue */
/** @typedef {{ id: number, body: string, html_url: string, user: { login: string } }} Comment */
/** @typedef {{ number: number, merged_at: string | null, merge_commit_sha: string | null,
 *   base: { ref: string } }} Pull */
/** @typedef {{ login: string, issues: Issue[], comments: Record<string, Comment[]>,
 *   pulls?: Record<string, Pull>, failResult?: "before" | "after" }} State */

const [dir = "", ...args] = process.argv.slice(2);
appendFileSync(join(dir, "gh.jsonl"), `${JSON.stringify(args)}\n`);

// `gh` has no use for the API key.
if ("ANTHROPIC_API_KEY" in process.env) appendFileSync(join(dir, "gh-key"), "got it\n");

/** @param {string} message @returns {never} */
function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
const unsupported = () => fail(`fake gh: unsupported: gh ${args.join(" ")}`);

let [method, target] = ["", ""];
/** @type {Record<string, string>} */
const fields = {};
if (args[0] !== "api") unsupported();
for (let i = 1; i < args.length; i++) {
  const arg = String(args[i]);
  if (arg === "-X" || arg === "--method") method = String(args[++i]);
  else if (["-f", "--raw-field", "-F", "--field"].includes(arg)) {
    const [key = "", ...rest] = String(args[++i]).split("=");
    let value = rest.join("=");
    // Only `-F` reads a file.
    if ((arg === "-F" || arg === "--field") && value.startsWith("@")) {
      value = readFileSync(value === "@-" ? 0 : value.slice(1), "utf8");
    }
    fields[key] = value;
  } else if (arg !== "--paginate") {
    if (arg.startsWith("-") || target) unsupported();
    target = arg;
  }
}
// As `gh` does: fields without a method make a POST.
method ||= Object.keys(fields).length > 0 ? "POST" : "GET";
const [path = "", search = ""] = target.replace(/^\//, "").split("?");
const query = new URLSearchParams(search);

const file = join(dir, "state.json");
/** @type {State} */
const state = JSON.parse(readFileSync(file, "utf8"));
/** @param {unknown} body */
const answer = (body) => {
  writeFileSync(file, JSON.stringify(state));
  process.stdout.write(JSON.stringify(body));
};

const route = /^repos\/(?:\{owner\}\/\{repo\}|acme\/ai-bootstrap)\/issues(\/(\d+)(\/comments)?)?$/;
const [matched, , number, comments] = route.exec(path) ?? [];
const issue = state.issues.find((i) => i.number === Number(number));
const pull = /^repos\/(?:\{owner\}\/\{repo\}|acme\/ai-bootstrap)\/pulls\/(\d+)$/.exec(path)?.[1];
if (path === "user" && method === "GET") answer({ login: state.login });
else if (pull && method === "GET") {
  const found = state.pulls?.[pull];
  if (found) answer(found);
  else fail("gh: Not Found (HTTP 404)");
} else if (!matched || (number && !issue)) fail("gh: Not Found (HTTP 404)");
else if (!issue && method === "GET") {
  const wanted = query.get("state") ?? "open";
  const labels = query.get("labels")?.split(",") ?? [];
  // Newest first unless asked, as GitHub does. Pull requests are in the list too.
  const up = query.get("direction") === "asc" ? 1 : -1;
  const found = state.issues
    .filter((i) => wanted === "all" || i.state === wanted)
    .filter((i) => labels.every((name) => i.labels.some((l) => l.name === name)))
    .sort((a, b) => up * a.created_at.localeCompare(b.created_at));
  const size = Number(query.get("per_page") ?? 30);
  const page = Number(query.get("page") ?? 1);
  answer(found.slice((page - 1) * size, page * size));
} else if (issue && comments && method === "GET") {
  answer(Number(query.get("page") ?? 1) > 1 ? [] : (state.comments[issue.number] ?? []));
} else if (issue && comments && method === "POST" && fields.body) {
  const list = (state.comments[issue.number] ??= []);
  const id = issue.number * 100 + list.length;
  const html_url = `${issue.html_url}#issuecomment-${id}`;
  // Once: the POST of a result, which has a table, fails before or after GitHub keeps it.
  const failing = /\|\s*:?-{3}/.test(fields.body) ? state.failResult : undefined;
  if (failing) delete state.failResult;
  if (failing !== "before") {
    list.push({ id, body: fields.body, html_url, user: { login: state.login } });
  }
  if (failing) {
    writeFileSync(file, JSON.stringify(state));
    fail("gh: Bad Gateway (HTTP 502)");
  }
  answer(list.at(-1));
} else if (issue && !comments && method === "GET") answer(issue);
else if (issue && !comments && method === "PATCH") {
  issue.state = fields.state ?? issue.state;
  answer(issue);
} else unsupported();
