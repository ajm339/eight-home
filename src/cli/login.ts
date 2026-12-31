import { createServer } from "node:http";
import { digest, nonce } from "../config/store.ts";
import {
  client,
  exchange,
  issuer,
  redirect_uri,
  resource,
  scope,
} from "../eight-sleep/oauth.ts";

import { loadHousehold } from "../config/household.ts";
const { names, sides } = loadHousehold();
const profile = process.argv[2];
if (!Object.hasOwn(sides, profile)) throw Error("Select a member ID from .env");
const { client_id } = await client();
const callback = new URL(redirect_uri);
const port = Number(callback.port);
const startPath = "/start/" + nonce();
let flow: { state: string; code_verifier: string; until: number } | null = null,
  done = false;
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  const fail = (code: number, text: string) => {
    res.writeHead(code, { "Content-Type": "text/plain" });
    res.end(text);
  };
  if (
    req.headers.host !== callback.host ||
    !["GET", "POST"].includes(req.method ?? "")
  )
    return fail(403, "Invalid request");
  const url = new URL(req.url ?? "/", callback);
  if (done) {
    server.close();
    if (process.env.EIGHT_RECOVERY_UI === "1") {
      res.writeHead(303, { Location: "http://127.0.0.1:49381/status" });
      return res.end();
    }
    return fail(
      200,
      "Signed in to Eight Sleep. Return to the terminal to check account and side verification. No Pod settings were changed.",
    );
  }
  if (url.pathname === "/connect/" + profile && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Eight Sleep for Google Home</title>
    <main><h1>Eight Sleep for Google Home</h1>
    <h2>${names[profile]} · ${sides[profile]} side</h2>
    <p>Have your Eight Sleep login ready. Finish signing in within five minutes of clicking below.</p>
    <form method="post" action="${startPath}"><button>Sign in with Eight Sleep</button></form>
    <p>Approve device access only. You can return here to restart if the session expires.</p></main></html>`);
  }
  if (
    url.pathname === startPath &&
    req.method === "POST" &&
    req.headers.origin === callback.origin
  ) {
    const code_verifier = nonce(),
      state = nonce();
    flow = { state, code_verifier, until: Date.now() + 600000 };
    const params = new URLSearchParams({
      client_id,
      response_type: "code",
      redirect_uri,
      resource,
      scope,
      state,
      code_challenge: digest(code_verifier),
      code_challenge_method: "S256",
    });
    res.writeHead(303, { Location: issuer + "/v1/ui/authorize?" + params });
    return res.end();
  }
  if (req.method !== "GET" || url.pathname !== callback.pathname)
    return fail(404, "Not found");
  const p = url.searchParams;
  if (
    !flow ||
    flow.until < Date.now() ||
    p.get("state") !== flow.state ||
    (p.has("iss") && p.get("iss") !== issuer)
  )
    return fail(400, "Incorrect or expired sign-in. Start again.");
  const { code_verifier } = flow;
  flow = null;
  if (!p.get("code"))
    return fail(
      400,
      "Access was not granted. Close this tab or restart the connection.",
    );
  try {
    const token = await exchange(profile, {
      code: p.get("code")!,
      code_verifier,
      redirect_uri,
      grant_type: "authorization_code",
    });
    console.log(
      "OAuth completed for",
      profile,
      "refresh available:",
      !!token.refresh_token,
      "scopes:",
      token.scope || "unspecified",
    );
    done = true;
    // Complete the transfer even if the browser closes before following /done.
    setTimeout(() => server.close(), 2000).unref();
    res.writeHead(303, { Location: "/done" });
    res.end();
  } catch (e) {
    console.error(e instanceof Error ? e.message : "Sign-in failed");
    return fail(502, "Token exchange failed. Restart sign-in.");
  }
});
server.listen(port, callback.hostname, () =>
  console.log("Open " + callback.origin + "/connect/" + profile),
);
setTimeout(() => server.close(), 30 * 60000).unref();
