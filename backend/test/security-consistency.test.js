import test, { before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const base=process.env.FINCORE_API_URL||"http://localhost:5000";
const webhookSecret=process.env.PROVIDER_WEBHOOK_SECRET||"local-provider-webhook-secret-change-me";
let token;
const headers=()=>({Authorization:`Bearer ${token}`,"Content-Type":"application/json"});
const key=p=>`${p}-${crypto.randomUUID()}`;
async function login(){
  const r=await fetch(`${base}/api/auth/demo-login`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"demo@fincore.local",password:"demo123"})});
  assert.equal(r.status,200,"demo login should create a server-side session");
  token=(await r.json()).data.token;
}
async function stepUp(){
  const c=await fetch(`${base}/api/auth/mfa/challenge`,{method:"POST",headers:headers()});
  assert.equal(c.status,201);
  const challenge=(await c.json()).data;
  const v=await fetch(`${base}/api/auth/mfa/verify`,{method:"POST",headers:headers(),body:JSON.stringify({challengeId:challenge.challengeId,code:challenge.simulationCode})});
  assert.equal(v.status,200);
  const r=await fetch(`${base}/api/auth/reauthenticate`,{method:"POST",headers:headers(),body:JSON.stringify({password:"demo123"})});
  assert.equal(r.status,200);
}
async function createIntent(amount=2500){
  const r=await fetch(`${base}/api/payment-intents`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("intent")},body:JSON.stringify({amountPaise:amount,description:"A12 automated test"})});
  return r;
}
async function sendWebhook(event){
  const body=JSON.stringify(event);
  const signature=crypto.createHmac("sha256",webhookSecret).update(body).digest("hex");
  return fetch(`${base}/api/webhooks/provider`,{method:"POST",headers:{"Content-Type":"application/json","x-fincore-signature":signature},body});
}

before(login);

test("A04 session, MFA, reauthentication, RBAC and revocation",async()=>{
  const noAuth=await fetch(`${base}/api/wallet`);
  assert.equal(noAuth.status,401);
  const sessions=await fetch(`${base}/api/auth/sessions`,{headers:headers()});
  assert.equal(sessions.status,200);
  assert.ok((await sessions.json()).data.length>=1);

  const roleDenied=await fetch(`${base}/api/operations/reconciliation`,{headers:headers()});
  assert.equal(roleDenied.status,403);

  const intent=await createIntent();
  assert.equal(intent.status,201);
  const id=(await intent.json()).data.id;

  const blocked=await fetch(`${base}/api/payment-intents/${id}/refunds`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("refund")},body:JSON.stringify({amountPaise:100,reason:"MFA gate check"})});
  assert.equal(blocked.status,403,"refund must require MFA and recent reauthentication");

  const challenge=await fetch(`${base}/api/auth/mfa/challenge`,{method:"POST",headers:headers()});
  const challengeData=(await challenge.json()).data;
  const badCode=await fetch(`${base}/api/auth/mfa/verify`,{method:"POST",headers:headers(),body:JSON.stringify({challengeId:challengeData.challengeId,code:challengeData.simulationCode==="000000"?"000001":"000000"})});
  assert.equal(badCode.status,401);

  await stepUp();
  const confirmed=await fetch(`${base}/api/payment-intents/${id}/confirm`,{method:"POST",headers:headers()});
  assert.equal(confirmed.status,200);
  const refund=await fetch(`${base}/api/payment-intents/${id}/refunds`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("refund")},body:JSON.stringify({amountPaise:100,reason:"A04 step-up protected refund"})});
  assert.equal(refund.status,201);

  const logout=await fetch(`${base}/api/auth/logout`,{method:"POST",headers:headers()});
  assert.equal(logout.status,200);
  const after=await fetch(`${base}/api/wallet`,{headers:headers()});
  assert.equal(after.status,401);
  await login();
});

test("A12 insufficient funds, idempotency race, concurrent transfers and ledger invariant",async()=>{
  const insufficient=await fetch(`${base}/api/transfers`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("insufficient")},body:JSON.stringify({amountPaise:100000000,description:"Insufficient funds test"})});
  assert.equal(insufficient.status,409);

  const invalid=await fetch(`${base}/api/payment-intents`,{method:"POST",headers:{...headers(),"Idempotency-Key":key("rounding")},body:JSON.stringify({amountPaise:0.5,description:"Invalid paise precision"})});
  assert.equal(invalid.status,400);
  const onePaise=await createIntent(1);
  assert.equal(onePaise.status,201);

  const sharedKey=key("parallel-same-key");
  const sharedBody=JSON.stringify({amountPaise:1,description:"Idempotency race"});
  const shared=await Promise.all(Array.from({length:8},()=>fetch(`${base}/api/transfers`,{method:"POST",headers:{...headers(),"Idempotency-Key":sharedKey},body:sharedBody})));
  assert.ok(shared.every(r=>[200,201].includes(r.status)));
  const sharedJson=await Promise.all(shared.map(r=>r.json()));
  assert.equal(new Set(sharedJson.map(x=>x.data.id)).size,1,"same idempotency key must create one transaction");

  const concurrent=await Promise.all(Array.from({length:12},(_,i)=>fetch(`${base}/api/transfers`,{method:"POST",headers:{...headers(),"Idempotency-Key":key(`parallel-${i}`)},body:JSON.stringify({amountPaise:1,description:"Concurrent one-paise transfer"})})));
  assert.ok(concurrent.every(r=>r.status===201),`expected 12 successful small transfers, got ${concurrent.map(r=>r.status).join(",")}`);

  const ledger=await fetch(`${base}/api/ledger/check`,{headers:headers()});
  assert.equal(ledger.status,200);
  assert.equal((await ledger.json()).data.balanced,true);
});

test("A12 failed settlement, webhook signature and replay protection",async()=>{
  const created=await createIntent(777);
  assert.equal(created.status,201);
  const intent=(await created.json()).data;
  const event={id:`evt_${crypto.randomUUID()}`,type:"payment.failed",data:{intentId:intent.id}};
  const first=await sendWebhook(event);
  assert.equal(first.status,200);
  const replay=await sendWebhook(event);
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).duplicate,true);

  const badBody=JSON.stringify({id:`evt_${crypto.randomUUID()}`,type:"payment.failed",data:{intentId:intent.id}});
  const bad=await fetch(`${base}/api/webhooks/provider`,{method:"POST",headers:{"Content-Type":"application/json","x-fincore-signature":"deadbeef"},body:badBody});
  assert.equal(bad.status,401);

  const all=await fetch(`${base}/api/transactions`,{headers:headers()});
  assert.equal(all.status,200);
  const ledger=await fetch(`${base}/api/ledger/check`,{headers:headers()});
  assert.equal((await ledger.json()).data.balanced,true);
});
