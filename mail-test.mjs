import assert from "node:assert/strict";
import { deliverInvite } from "./supabase/functions/trade/mail.mjs";
let args = {
  from: "qa@example.invalid",
  apiKey: "mock",
  email: "operator@example.invalid",
  business: "qa",
  key: "repeat",
  token: "fixture",
};
let captured = [];
function simulate(ok) {
  return async (url, req) => {
    captured.push(req);
    return { ok };
  };
}
assert.equal(await deliverInvite({ ...args, apiKey: "" }, simulate(true)), 503);
assert.equal(captured.length, 0);
assert.equal(await deliverInvite(args, simulate(false)), 502);
assert.equal(await deliverInvite(args, simulate(true)), 200);
assert.equal(
  captured[0].headers["Idempotency-Key"],
  captured[1].headers["Idempotency-Key"],
);
assert.equal(captured[0].body, captured[1].body);
assert.deepEqual(JSON.parse(captured[1].body).to, [args.email]);
assert.equal(
  await deliverInvite(args, async () => {
    throw Error("timeout");
  }),
  502,
);
console.log("Simulated invitation delivery and retry OK");
