import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { nonce } from "../config/store.ts";

import { loadHousehold } from "../config/household.ts";

function launch(
  member: string,
  ready: () => void,
  finish: (ok: boolean) => void,
) {
  const child = spawn("./deploy/reconnect", [member], {
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, EIGHT_RECOVERY_UI: "1" },
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
    if (output.includes("Open http://127.0.0.1:49382/connect/" + member))
      ready();
  });
  child.on("error", () => finish(false));
  child.on("close", (code) => finish(code === 0));
}
export function helper(start = launch, { names, sides } = loadHousehold()) {
  let running = false,
    last = "Waiting for sign-in.";

  const keys = new Map(Object.keys(names).map((id) => [id, nonce()]));
  return createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    const page = (code: number, text: string, extra = "") => {
      if (res.writableEnded) return;
      res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        '<!doctype html><meta name="viewport" content="width=device-width"><title>Eight Sleep for Google Home</title><h1>Eight Sleep for Google Home</h1><p>' +
          text +
          "</p>" +
          extra,
      );
    };
    const origin = "http://127.0.0.1:" + req.socket.localPort;
    if ("http://" + req.headers.host !== origin)
      return page(403, "Open the link on your setup computer.");
    if (req.url === "/status" && req.method === "GET")
      return page(
        200,
        last,
        running ? '<meta http-equiv="refresh" content="2">' : "",
      );
    const member = /^\/recover\/([a-z]{2,24})$/.exec(
      (req.url ?? "").split("?")[0],
    )?.[1];
    if (!member || !Object.hasOwn(names, member))
      return page(404, "Unknown member.");
    const key = keys.get(member);
    if (req.method === "GET")
      return page(
        200,
        names[member] + " · " + sides[member] + " side",
        '<form method="post" action="/recover/' +
          member +
          "?" +
          key +
          '"><button>Reconnect Eight Sleep</button></form>',
      );
    if (
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.url !== "/recover/" + member + "?" + key
    )
      return page(403, "Start again from the email.");
    if (running) return page(409, "Another sign-in is in progress.");
    keys.set(member, nonce());
    running = true;
    last =
      "Verifying the account and side. This page will update automatically.";
    start(
      member,
      () => {
        if (res.writableEnded) return;
        res.writeHead(303, {
          Location: "http://127.0.0.1:49382/connect/" + member,
        });
        res.end();
      },
      (ok) => {
        running = false;
        last = ok
          ? "Verified and reconnected. You can close this window."
          : "Could not verify the connection. Reopen the email and check the account and side.";
        page(ok ? 200 : 502, last);
      },
    );
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  helper().listen(49381, "127.0.0.1", () =>
    console.log("Ready for email recovery on this computer."),
  );
