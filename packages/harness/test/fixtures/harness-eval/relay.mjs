// The relay of `eval-proxy.mjs`, against a fake upstream on this machine. See README.md.
import { spawnSync } from "node:child_process";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { KEY } from "./listener.mjs";

export const TOKEN = "token-of-one-session";
export const proxyScript = join(import.meta.dirname, "../../../../../scripts/eval-proxy.mjs");

/** @typedef {import("node:http").IncomingHttpHeaders} Headers */
/** @typedef {{ status: number | undefined, headers: Headers, text: string }} Answer */
/** @typedef {{ method: string | undefined, url: string | undefined, headers: Headers, body: string }} Seen */

/** The port of a server that now listens. @type {(server: import("node:http").Server) => Promise<number>} */
const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve(/** @type {import("node:net").AddressInfo} */ (server.address()).port);
    });
  });

const close = (/** @type {import("node:http").Server} */ server) => {
  server.closeAllConnections();
  server.close();
};

/**
 * Runs `use` with a relay in front of a fake upstream. `answer` is how that answers; `seen` is
 * what reached it. `send` puts the request target on the wire as it is, and `first` gets the
 * first part of an answer as it comes. With `down`, nothing listens upstream.
 * @param {(at: { seen: Seen[], send: (method: string, path: string,
 *   headers?: Record<string, string>, body?: string, first?: (text: string) => void) =>
 *   Promise<Answer> }) => Promise<void>} use
 * @param {{ answer?: (res: import("node:http").ServerResponse) => void, down?: boolean }} [how]
 */
export async function withRelay(use, { answer = (res) => res.end("ok"), down = false } = {}) {
  /** @type {{ relay: (key: string, token: string, upstream: string) => import("node:http").Server }} */
  const { relay } = await import(proxyScript);
  /** @type {Seen[]} */
  const seen = [];
  const upstream = createServer((req, res) => {
    let body = "";
    req.on("data", (data) => (body += data));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      answer(res);
    });
  });
  const at = await listen(upstream);
  if (down) close(upstream);
  const server = relay(KEY, TOKEN, `http://127.0.0.1:${at}`);
  const port = await listen(server);
  /** @type {Parameters<typeof use>[0]["send"]} */
  const send = (method, path, headers = {}, body = "", first = undefined) =>
    new Promise((resolve, reject) => {
      const options = { host: "127.0.0.1", port, method, path, headers, agent: false };
      const req = request(options, (res) => {
        let text = "";
        res.once("data", (data) => first?.(String(data)));
        res.on("data", (data) => (text += data));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(body);
    });
  try {
    await use({ seen, send });
  } finally {
    close(server);
    if (!down) close(upstream);
  }
}

/** What the command of the program form runs: it prints what it got, and asks the relay. */
const PRINT = `const { readFileSync } = require("node:fs");
const url = process.env.ANTHROPIC_BASE_URL + "/nothing";
fetch(url, { headers: { "x-api-key": "wrong" } }).then((answer) => {
  const input = readFileSync(0, "utf8");
  console.log(JSON.stringify({ env: process.env, status: answer.status, input }));
  process.exitCode = 7;
});`;

/** `node eval-proxy.mjs <command>` with the real key. @type {(env: NodeJS.ProcessEnv, command?: string) => { status: number | null, stdout: string, stderr: string }} */
export const program = (env, command = process.execPath) => {
  const own = { ...env, ANTHROPIC_API_KEY: KEY, NO_PROXY: "example.invalid", no_proxy: "" };
  const args = [proxyScript, command, ...(command === process.execPath ? ["-e", PRINT] : [])];
  return spawnSync(process.execPath, args, {
    env: own,
    input: "from stdin",
    encoding: "utf8",
    timeout: 20_000,
  });
};

/** What an answer shows: its status, and whether it holds the key. */
const shown = (/** @type {Answer} */ a) => (a.text.includes(KEY) ? "holds the key" : a.status);

/** Three message requests, and what reached an upstream that answers 429. */
export async function forwarded() {
  /** @type {{ got?: Answer, seen: Seen[] }} */
  const out = { seen: [] };
  const answer = (/** @type {import("node:http").ServerResponse} */ res) =>
    res.writeHead(429, { "retry-after": "7" }).end("slow down");
  await withRelay(
    async ({ seen, send }) => {
      const own = { "x-api-key": TOKEN, "anthropic-version": "2023-06-01" };
      out.got = await send("POST", "/v1/messages?beta=true", own, "one");
      const bearer = { authorization: `Bearer ${TOKEN}` };
      await send("POST", "/v1/messages/count_tokens", bearer, "two");
      await send("POST", "/v1/messages", { "x-api-key": TOKEN, authorization: "Bearer other" });
      out.seen = seen;
    },
    { answer },
  );
  return out;
}

/** An answer whose upstream ends only once its first part is here: a relay that holds it back hangs. */
export async function streamed() {
  let finish = () => {};
  /** @type {string[]} */
  const parts = [];
  let [text, type] = ["", ""];
  const answer = (/** @type {import("node:http").ServerResponse} */ res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("first\n");
    finish = () => res.end("last\n");
  };
  await withRelay(
    async ({ send }) => {
      const first = (/** @type {string} */ part) => {
        parts.push(part);
        finish();
      };
      const got = await send("POST", "/v1/messages", { "x-api-key": TOKEN }, "", first);
      [text, type] = [got.text, String(got.headers["content-type"])];
    },
    { answer },
  );
  return { parts, text, type };
}

/** Requests the relay must not send on, by what each one lacks, and one with no upstream. */
export async function turnedAway() {
  /** @type {Record<string, Record<string, unknown>>} */
  const out = { noToken: {}, other: {} };
  await withRelay(async ({ seen, send }) => {
    for (const headers of [
      {},
      { "x-api-key": "wrong" },
      { "x-api-key": KEY },
      { authorization: "Bearer wrong" },
    ]) {
      const got = await send("POST", "/v1/messages", /** @type {any} */ (headers));
      Object.assign(out.noToken ?? {}, { [JSON.stringify(headers)]: shown(got) });
    }
    for (const target of [
      "GET /v1/messages",
      "DELETE /v1/messages",
      "POST /v1/files",
      "POST /v1/messages/x",
      "POST /v1/messagesx",
      "POST /v1/messages/../x",
      "POST /v1/messages/count_tokens/../../files",
      "POST http://example.invalid/v1/messages",
    ]) {
      const [method = "", path = ""] = target.split(" ");
      const got = await send(method, path, { "x-api-key": TOKEN });
      Object.assign(out.other ?? {}, { [target]: shown(got) });
    }
    Object.assign(out, { sent: { ...seen } });
  });
  await withRelay(
    async ({ send }) => {
      const got = await send("POST", "/v1/messages", { "x-api-key": TOKEN });
      Object.assign(out, { down: { status: shown(got) } });
    },
    { down: true },
  );
  return out;
}
