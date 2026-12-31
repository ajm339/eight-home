import "./fixtures/context.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { emailPairing } from "../src/pairing/email.ts";
import { pairingScreen } from "../src/pairing/page.ts";
const config = {
  from: "bed@example.org",
  to: "owner@example.org",
  apiKey: "dummy",
};
test("Email pairing is opt-in. No address or credential is published", () => {
  assert.equal(emailPairing(undefined), null);
  assert.throws(() =>
    emailPairing({ ...config, to: "a@example.org,b@example.org" }),
  );
  assert.match(pairingScreen(false), /No email is sent/);
  assert.doesNotMatch(pairingScreen(false), /Email me a code/);
  assert.match(pairingScreen(true), /Email me a code/);
  assert.doesNotMatch(pairingScreen(true, "sent"), /example.org|dummy/);
});
test("Email codes are rate-limited, single-use and bound to their linking flow", async () => {
  let now = 1e7,
    code = "";
  const send = async (url: string, req: { body: string }) => {
    assert.equal(url, "https://api.resend.com/emails");
    const data = JSON.parse(req.body);
    assert.deepEqual(data.to, [config.to]);
    code = data.text.match(/\d{8}/)[0];
    return Response.json({ id: "simulated" });
  };
  const mail = emailPairing(config, { send, clock: () => now });
  assert.ok(mail);
  assert.equal(await mail.issue("A"), "sent");
  assert.equal(await mail.issue("B"), "limited");
  assert.equal(mail.verify("B", code), false);
  assert.equal(mail.verify("A", code), true);
  assert.equal(mail.verify("A", code), false);
  now += 61000;
  await mail.issue("A");
  for (let n = 0; n < 5; n++) assert.equal(mail.verify("A", "wrong"), false);
  assert.equal(mail.verify("A", code), false);
  now += 61000;
  await mail.issue("A");
  now += 600001;
  assert.equal(mail.verify("A", code), false);
});
test("Failed email delivery does not activate a code", async () => {
  let code = "";
  const mail = emailPairing(config, {
    send: async (_, req) => {
      code = JSON.parse(req.body).text.match(/\d{8}/)[0];
      return new Response(null, { status: 503 });
    },
  });
  assert.ok(mail);
  assert.equal(await mail.issue("A"), "unavailable");
  assert.equal(mail.verify("A", code), false);
});
test("Email pairing alone never enables recovery alerts", async () => {
  let calls = 0;
  const mail = emailPairing(config, {
    send: async () => {
      calls++;
      return new Response();
    },
  });
  assert.ok(mail);
  assert.equal(await mail.notify("jo"), false);
  assert.equal(calls, 0);
});
