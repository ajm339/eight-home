import { pairingScreen } from "./linking.js";
import { emailPairing } from "./email-pairing.js";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { digest, load, nonce, save } from "./oauth.js";
import { sides } from "./household.js";
import { fulfillment } from "./home.js";

function same(a, b) {
  return (
    !!a &&
    !!b &&
    timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
  );
}
async function body(req) {
  let size = 0,
    parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32768) throw Error("Request too large");
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString();
}
// Only one household. One short-lived pairing credential is generated locally.
// The Google credential never grants direct access to the Eight Sleep server.
export function createBridge({
  project,
  secret,
  agent,
  provider,
  readGrant,
  writeGrant,
  redeem,
  email = null,
}) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || !agent || !secret)
    throw Error("Missing Google project or credentials");
  const redirects = ["oauth-redirect", "oauth-redirect-sandbox"].map(
    (host) => "https://" + host + ".googleusercontent.com/r/" + project,
  );
  const client = "eight-home";
  const codes = new Map();
  const fulfill = fulfillment(provider, agent);
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    const json = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const deny = () => json(401, { error: "invalid_client" });
    const invalid = () => json(400, { error: "invalid_grant" });
    try {
      const { pathname, searchParams: q } = new URL(
        req.url,
        "http://localhost",
      );
      if (pathname === "/health") return json(200, { ok: true });
      if (pathname === "/authorize" && ["GET", "POST"].includes(req.method)) {
        const uri = q.get("redirect_uri");
        if (
          !redirects.includes(uri) ||
          q.get("client_id") !== client ||
          q.get("response_type") !== "code" ||
          !q.get("state")
        )
          return invalid();
        const page = (status, code = 200) => {
          res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" });
          return res.end(pairingScreen(!!email, status));
        };
        if (req.method === "GET") return page();
        const form = new URLSearchParams(await body(req));
        const flow = digest(JSON.stringify([uri, q.get("state")]));
        if (email && form.get("send") === "email")
          return page(await email.issue(flow));
        const key = form.get("key")?.trim();
        if (!key || !(email?.verify(flow, key) || (await redeem(key))))
          return page("invalid", 401);
        email?.reset();
        const code = nonce();
        codes.clear();
        codes.set(digest(code), { uri, expires: Date.now() + 120000 });
        const redirect = new URL(uri);
        redirect.searchParams.set("state", q.get("state"));
        redirect.searchParams.set("code", code);
        res.writeHead(302, { Location: redirect.href });
        return res.end();
      }
      if (pathname === "/token" && req.method === "POST") {
        const p = new URLSearchParams(await body(req));
        const auth = req.headers.authorization;
        const ok = auth
          ? same(
              auth,
              "Basic " + Buffer.from(client + ":" + secret).toString("base64"),
            )
          : p.get("client_id") === client &&
            same(p.get("client_secret"), secret);
        if (!ok) return deny();
        const grant = p.get("grant_type");
        let refresh_token;
        if (grant === "authorization_code") {
          const key = digest(p.get("code") || "");
          const entry = codes.get(key);
          if (
            !entry ||
            entry.expires <= Date.now() ||
            entry.uri !== p.get("redirect_uri")
          )
            return invalid();
          codes.delete(key);
          refresh_token = nonce();
        } else if (grant === "refresh_token") {
          const current = await readGrant();
          refresh_token = p.get("refresh_token");
          if (!refresh_token || !same(current?.refresh, digest(refresh_token)))
            return invalid();
        } else return invalid();
        const access_token = nonce();
        await writeGrant({
          refresh: digest(refresh_token),
          access: digest(access_token),
          expires: Date.now() + 3600000,
        });
        return json(200, {
          token_type: "Bearer",
          access_token,
          expires_in: 3600,
          ...(grant === "authorization_code" ? { refresh_token } : {}),
        });
      }
      if (pathname === "/fulfillment" && req.method === "POST") {
        const bearer = req.headers.authorization?.match(
          /^Bearer ([A-Za-z0-9_-]+)$/,
        )?.[1];
        const current = await readGrant();
        if (
          !bearer ||
          !current ||
          current.expires <= Date.now() ||
          !same(current.access, digest(bearer))
        )
          return deny();
        const request = JSON.parse(await body(req));
        const started = Date.now();
        const reply = await fulfill(request);
        if (request.inputs[0].intent === "action.devices.QUERY") {
          const summary = Object.entries(reply.payload.devices).map(
            ([id, state]) => {
              const safe = Object.hasOwn(
                sides,
                id.replace(/-(alarm|reconnect)$/, ""),
              )
                ? id
                : "unknown";
              return safe + "=" + (state.errorCode || state.status);
            },
          );
          console.log(
            "Home query",
            summary.join(" "),
            Date.now() - started,
            "ms",
          );
        }
        if (request.inputs[0].intent === "action.devices.EXECUTE") {
          for (const result of reply.payload.commands) {
            const id = result.ids[0];
            const target =
              typeof id === "string" &&
              Object.hasOwn(sides, id.replace(/-(alarm|tomorrow-\d{4})$/, ""))
                ? id
                : "unknown";
            const commands = request.inputs[0].payload.commands
              .filter((c) => c.devices.some((d) => d.id === id))
              .flatMap((c) => c.execution.map((e) => e.command));
            const kinds = commands.map(
              (c) =>
                ["OnOff", "SetTemperature", "SetModes", "SetToggles"].find(
                  (type) => c === "action.devices.commands." + type,
                ) || "unsupported",
            );
            console.log(
              "Home control",
              target,
              kinds.join(","),
              result.status,
              result.errorCode ?? "verified",
              Date.now() - started,
              "ms",
            );
          }
        }
        if (reply === null) await writeGrant(null);
        console.log(
          "Google Home intent",
          String(request.inputs[0].intent).slice(0, 40),
        );
        return json(200, reply ?? {});
      }
      return json(404, { error: "not_found" });
    } catch {
      return json(400, { error: "invalid_request" });
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const config = await load("google");
  if (!config) throw Error("Run node setup.js PROJECT_ID first");
  const mode = process.env.EIGHT_MODE;
  if (!["live", "simulation"].includes(mode))
    throw Error("Select EIGHT_MODE explicitly");
  const data = Object.fromEntries(
    Object.entries(sides).map(([id, side]) => [
      id,
      { side, online: true, on: true, level: 0 },
    ]),
  );
  const emailConfig = await load("email");
  const email = emailPairing(emailConfig);
  const provider =
    mode === "live"
      ? await (
          await import("./live.js")
        ).liveProvider({
          notify: emailConfig?.recoveryAlerts === true ? email.notify : null,
        })
      : {
          profiles: Object.keys(data),
          read: (id) => ({ ...data[id] }),
          set: (id, change) => Object.assign(data[id], change),
        };
  let redeeming = false;
  const server = createBridge({
    ...config,
    email,
    provider,
    readGrant: () => load("grant"),
    writeGrant: (g) => save("grant", g),
    async redeem(key) {
      if (!key || redeeming) return false;
      redeeming = true;
      try {
        const pair = await load("pair");
        if (
          !pair ||
          pair.expires <= Date.now() ||
          !same(pair.hash, digest(key))
        )
          return false;
        await save("pair", null);
        return true;
      } finally {
        redeeming = false;
      }
    },
  });
  server.listen(49383, "127.0.0.1", () =>
    console.log(
      "Listening on loopback",
      mode,
      provider.profiles.length,
      "profiles",
    ),
  );
}
