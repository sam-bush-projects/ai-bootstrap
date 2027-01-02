// Holds the API key outside the box (docs/specs/harness-eval-on-request.md). Code in the box can
// have `claude` send its key anywhere (`ANTHROPIC_BASE_URL` in `~/.claude.json`), so the box gets
// a token that is only good here, and this relay puts the key on. It connects directly, so it ignores
// HTTPS_PROXY. Node built-ins only.
//
//   node eval-proxy.mjs <command> [...args]   runs the command with the relay's address and token
import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, request as http } from "node:http";
import { request as https } from "node:https";
import { pipeline } from "node:stream";

// The raw target: a path that is not normalised can't climb to another endpoint.
const ALLOWED = /^\/v1\/messages(\/count_tokens)?(\?[!-~]*)?$/;
// Of one connection only, or a login of the caller's.
const DROPPED =
  /^(host|authorization|x-api-key|connection|keep-alive|proxy-.*|te|trailer|transfer-encoding|upgrade|expect)$/;

const passed = (/** @type {import("node:http").IncomingHttpHeaders} */ headers) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => !DROPPED.test(name)));
// Hashes have one length, so the comparison takes the same time for every guess.
const hash = (/** @type {string} */ text) => createHash("sha256").update(text).digest();

/** A server that sends message requests that carry `token` on to `upstream` with `key`. @type {(key: string, token: string, upstream?: string) => import("node:http").Server} */
export function relay(key, token, upstream = "https://api.anthropic.com") {
  const to = new URL(upstream);
  const send = to.protocol === "https:" ? https : http;
  return createServer((req, res) => {
    const bearer = req.headers.authorization?.replace(/^Bearer /i, "");
    const given = [req.headers["x-api-key"], bearer];
    if (!given.some((g) => typeof g === "string" && timingSafeEqual(hash(g), hash(token)))) {
      return void res.writeHead(401).end();
    }
    if (req.method !== "POST" || !ALLOWED.test(req.url ?? "")) {
      return void res.writeHead(404).end();
    }
    const headers = { ...passed(req.headers), "x-api-key": key };
    const out = send(to, { method: req.method, path: req.url, headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, passed(answer.headers));
      // Ends both when either side fails or goes away.
      pipeline(answer, res, () => {});
    });
    out.on("error", () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    res.on("close", () => {
      if (!res.writableFinished) out.destroy();
    });
    req.pipe(out);
  });
}

/** Runs `command` with a relay to itself, and exits with its status. */
function run(/** @type {string} */ command, /** @type {string[]} */ args) {
  const { ANTHROPIC_API_KEY: key = "", ...env } = process.env;
  const token = randomBytes(24).toString("hex");
  const server = relay(key, token);
  server.listen(0, "127.0.0.1", () => {
    const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
    // A proxy of the host's can't reach this machine's loopback.
    for (const name of ["NO_PROXY", "no_proxy"]) {
      env[name] = [env[name], "127.0.0.1"].filter(Boolean).join(",");
    }
    Object.assign(env, { ANTHROPIC_API_KEY: token });
    env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${port}`;
    const child = spawn(command, args, { env, stdio: "inherit" });
    child.on("error", (error) => {
      console.error(`eval-proxy: ${command}: ${error.message}`);
      process.exit(1);
    });
    // No code: a signal killed it.
    child.on("exit", (code) => process.exit(code ?? 1));
  });
}

if (import.meta.main) {
  const [command = "", ...args] = process.argv.slice(2);
  run(command, args);
}
