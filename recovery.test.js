import "./fixtures/context.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { access, save, load, issuer } from "./oauth.js";
import { enroll } from "./enroll.js";

const token = {
  user_id: "owner",
  userId: "owner",
  access_token: "stale",
  refresh_token: "rotate",
  scope: "read_device write_device",
  expires: 1,
};
const partner = { ...token, user_id: "partner", userId: "partner" };
const grant = { refresh: "google-grant" };
async function setup() {
  await save("jo", token);
  await save("sam", partner);
  await save("grant", grant);
  await save("client", { client_id: "fixture" });
}
async function unchanged() {
  assert.deepEqual(await load("grant"), grant);
  assert.deepEqual(await load("sam"), partner);
}
test("Concurrent expiry rotates once and retains member identity across reload", async (t) => {
  await setup();
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, issuer + "/v1/tokens");
    assert.equal(options.body.get("refresh_token"), "rotate");
    return Response.json({
      access_token: "fresh",
      refresh_token: "rotated",
      expires_in: 3600,
    });
  });
  assert.deepEqual(await Promise.all([access("jo"), access("jo")]), [
    "fresh",
    "fresh",
  ]);
  const restarted = await import("./oauth.js?restart");
  assert.equal(await restarted.access("jo"), "fresh");
  assert.equal(mock.mock.callCount(), 1);
  assert.equal((await load("jo")).refresh_token, "rotated");
  await unchanged();
});
test("Rejected refresh, mismatched identities and duplicate accounts cannot overwrite a grant", async (t) => {
  await setup();
  let response = Response.json({ error: "invalid_grant" }, { status: 400 });
  t.mock.method(globalThis, "fetch", async () => response);
  await assert.rejects(access("jo"), /invalid_grant/);
  response = Response.json({ ...partner, expires_in: 3600 });
  await assert.rejects(access("jo"), /account changed/);
  const renewed = {
    ...token,
    access_token: "renewed",
    expires: Date.now() + 3600000,
  };
  const right = async (bearer, fn) =>
    fn(async () => ({ hasDevice: true, side: "right" }));
  for (const id of ["other", "partner"])
    await assert.rejects(
      enroll("jo", { ...renewed, user_id: id, userId: id }, right),
      /original/,
    );
  await assert.rejects(
    enroll("jo", { ...renewed, user_id: "other" }, right),
    /inconsistent/,
  );
  assert.deepEqual(await load("jo"), token);
  await enroll("jo", renewed, right);
  assert.equal(await access("jo"), "renewed");
  await unchanged();
  await assert.rejects(enroll("sam", renewed, right), /another member/);
  await unchanged();
});

test("Rejected renewal returns Google authFailure and alerts only the affected member", async (t) => {
  const { liveProvider } = await import("./live.js");
  const { fulfillment } = await import("./home.js");
  const { emailPairing } = await import("./email-pairing.js");
  await setup();
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "invalid_grant" }, { status: 400 }),
  );
  const messages = [];
  const mail = emailPairing(
    {
      from: "sender@example.org",
      to: "owner@example.org",
      apiKey: "fake",
      recoveryAlerts: true,
    },
    {
      send: async (url, req) => {
        messages.push(JSON.parse(req.body));
        return Response.json({ id: "fake" });
      },
    },
  );
  const provider = await liveProvider({ notify: mail.notify });
  const handler = fulfillment(provider, "fixture");
  const response = await handler({
    requestId: "r",
    inputs: [
      {
        intent: "action.devices.QUERY",
        payload: { devices: [{ id: "jo" }, { id: "jo-alarm" }] },
      },
    ],
  });
  assert.equal(response.payload.devices.jo.errorCode, "authFailure");
  assert.equal(
    response.payload.devices["jo-alarm"].errorCode,
    "deviceNotFound",
  );
  assert.equal(messages.length, 0);
  const send = (ack) =>
    handler({
      requestId: "same",
      inputs: [
        {
          intent: "action.devices.EXECUTE",
          payload: {
            commands: [
              {
                devices: [{ id: "jo-reconnect" }],
                execution: [
                  {
                    command: "action.devices.commands.OnOff",
                    params: { on: true },
                    ...(ack ? { challenge: { ack: true } } : {}),
                  },
                ],
              },
            ],
          },
        },
      ],
    });
  assert.equal(
    (await send(false)).payload.commands[0].challengeNeeded.type,
    "ackNeeded",
  );
  assert.equal(messages.length, 0);
  assert.equal((await send(true)).payload.commands[0].status, "SUCCESS");
  await send(true);
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /49381\/recover\/jo/);
  assert.doesNotMatch(messages[0].text, /rotate|stale|sam/);
  assert.deepEqual(messages[0].to, ["owner@example.org"]);
  await unchanged();
});

test("Recovery link requires an explicit local action and redirects only to the selected member", async (t) => {
  const { helper } = await import("./recovery-helper.js");
  const { once } = await import("node:events");
  let done;
  const started = [];
  const server = helper((member, ready, finish) => {
    started.push(member);
    done = finish;
    ready();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await (await fetch(origin + "/recover/sam")).text();
  assert.match(page, /Sam · left/);
  const path = page.match(/action="([^"]+)"/)[1];
  const send = (p, source = origin) =>
    fetch(origin + p, {
      method: "POST",
      headers: { origin: source },
      redirect: "manual",
    });
  assert.equal((await send(path, "https://example.org")).status, 403);
  assert.equal((await send(path.replace("sam", "jo"))).status, 403);
  assert.deepEqual(started, []);
  const response = await send(path);
  assert.equal(
    response.headers.get("location"),
    "http://127.0.0.1:49382/connect/sam",
  );
  assert.deepEqual(started, ["sam"]);
  done(true);
  assert.match(
    await (await fetch(origin + "/status")).text(),
    /Verified and reconnected/,
  );
  assert.equal((await send(path)).status, 403);
});
