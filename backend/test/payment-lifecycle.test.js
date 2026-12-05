import test, { before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const base = process.env.FINCORE_API_URL || "http://localhost:5000";
const webhookSecret = process.env.PROVIDER_WEBHOOK_SECRET || "local-provider-webhook-secret-change-me";
let token;
const headers = () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
const key = (prefix) => `${prefix}-${crypto.randomUUID()}`;

before(async () => {
  const r = await fetch(`${base}/api/auth/demo-login`, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email:"demo@fincore.local",password:"demo123"})
  });
  assert.equal(r.status,200,"API must be running and demo login configured");
  token=(await r.json()).data.token;
});

async function stepUpForSensitiveAction() {
  const challengeResponse = await fetch(`${base}/api/auth/mfa/challenge`, {method:"POST",headers:headers()});
  assert.equal(challengeResponse.status,201);
  const challenge = (await challengeResponse.json()).data;
  const verifyResponse = await fetch(`${base}/api/auth/mfa/verify`, {
    method:"POST",headers:headers(),
    body:JSON.stringify({challengeId:challenge.challengeId,code:challenge.simulationCode})
  });
  assert.equal(verifyResponse.status,200);
  const reauthResponse = await fetch(`${base}/api/auth/reauthenticate`, {
    method:"POST",headers:headers(),body:JSON.stringify({password:"demo123"})
  });
  assert.equal(reauthResponse.status,200);
}
test("payment intent capture, refund, transfer reversal, webhook signature/replay and CSV statement", async () => {
  const create = await fetch(`${base}/api/payment-intents`, {method:"POST",headers:{...headers(),"Idempotency-Key":key("intent")},body:JSON.stringify({amountPaise:2500,description:"Integration test top-up"})});
  assert.equal(create.status,201);
  const intent=(await create.json()).data;

  const confirm = await fetch(`${base}/api/payment-intents/${intent.id}/confirm`,{method:"POST",headers:headers()});
  assert.equal(confirm.status,200);
  const confirmed=(await confirm.json()).data;
  assert.equal(confirmed.status,"SUCCEEDED");
  const duplicateConfirm=await fetch(`${base}/api/payment-intents/${intent.id}/confirm`,{method:"POST",headers:headers()});
  assert.equal(duplicateConfirm.status,200);
  assert.equal((await duplicateConfirm.json()).duplicate,true);

  await stepUpForSensitiveAction();
  const refundKey=key("refund");
  const refundBody=JSON.stringify({amountPaise:500,reason:"Integration test refund"});
  const refund=await fetch(`${base}/api/payment-intents/${intent.id}/refunds`,{method:"POST",headers:{...headers(),"Idempotency-Key":refundKey},body:refundBody});
  assert.equal(refund.status,201);
  const refundReplay=await fetch(`${base}/api/payment-intents/${intent.id}/refunds`,{method:"POST",headers:{...headers(),"Idempotency-Key":refundKey},body:refundBody});
  assert.equal(refundReplay.status,200);
  assert.equal((await refundReplay.json()).duplicate,true);

  const transfer=await fetch(`${base}/api/transfers`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("transfer")},body:JSON.stringify({amountPaise:100,description:"Reversal integration test"})});
  assert.equal(transfer.status,201);
  const tx=(await transfer.json()).data;
  await stepUpForSensitiveAction();
  const reverseKey=key("reverse");
  const reverse=await fetch(`${base}/api/transfers/${tx.id}/reverse`,{method:"POST",headers:{...headers(),"Idempotency-Key":reverseKey},body:JSON.stringify({reason:"Integration test reversal"})});
  assert.equal(reverse.status,201);
  const reverseReplay=await fetch(`${base}/api/transfers/${tx.id}/reverse`,{method:"POST",headers:{...headers(),"Idempotency-Key":reverseKey},body:JSON.stringify({reason:"Integration test reversal"})});
  assert.equal(reverseReplay.status,200);
  assert.equal((await reverseReplay.json()).duplicate,true);

  const webhookIntentRes=await fetch(`${base}/api/payment-intents`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("webhook-intent")},body:JSON.stringify({amountPaise:777,description:"Webhook test top-up"})});
  assert.equal(webhookIntentRes.status,201);
  const webhookIntent=(await webhookIntentRes.json()).data;
  const event=JSON.stringify({id:`evt_${crypto.randomUUID()}`,type:"payment.succeeded",data:{intentId:webhookIntent.id}});
  const signature=crypto.createHmac("sha256",webhookSecret).update(event).digest("hex");
  const wh=await fetch(`${base}/api/webhooks/provider`,{method:"POST",headers:{"Content-Type":"application/json","x-fincore-signature":signature},body:event});
  assert.equal(wh.status,200);
  const replay=await fetch(`${base}/api/webhooks/provider`,{method:"POST",headers:{"Content-Type":"application/json","x-fincore-signature":signature},body:event});
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).duplicate,true);

  const bad=await fetch(`${base}/api/webhooks/provider`,{method:"POST",headers:{"Content-Type":"application/json","x-fincore-signature":"00"},body:event});
  assert.equal(bad.status,401);

  const statement=await fetch(`${base}/api/statements?format=csv`,{headers:headers()});
  assert.equal(statement.status,200);
  assert.match(statement.headers.get("content-type"),/text\/csv/);
  const notices=await fetch(`${base}/api/notifications`,{headers:headers()});
  assert.equal(notices.status,200);
  assert.ok((await notices.json()).data.length>=4);

  const ledger=await fetch(`${base}/api/ledger/check`,{headers:headers()});
  assert.equal((await ledger.json()).data.balanced,true);
});

