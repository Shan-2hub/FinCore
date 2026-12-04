import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = "http://localhost:5000/api";

test("FinCore financial API integration workflow", async (t) => {
  let health;

  try {
    health = await fetch(`${BASE}/health`);
  } catch {
    t.skip("Backend is not running. Start npm run dev first.");
    return;
  }

  assert.equal(health.status, 200);

  const loginResponse = await fetch(`${BASE}/auth/demo-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "demo@fincore.local",
      password: "demo123"
    })
  });

  assert.equal(loginResponse.status, 200);

  const login = await loginResponse.json();
  assert.ok(login.data.token);

  const token = login.data.token;

  async function api(path, options = {}) {
    return fetch(`${BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });
  }

  await t.test("Reject unauthenticated wallet requests", async () => {
    const response = await fetch(`${BASE}/wallet`);
    assert.equal(response.status, 401);
  });

  const walletResponse = await api("/wallet");
  assert.equal(walletResponse.status, 200);

  const wallet = await walletResponse.json();
  const initialBalance = wallet.data.balance_paise;

  let beneficiaryId;

  await t.test("Create beneficiary", async () => {
    const response = await api("/beneficiaries", {
      method: "POST",
      body: JSON.stringify({
        name: "Automated Test Beneficiary",
        accountRef: `TEST-${randomUUID().slice(0, 20)}`
      })
    });

    assert.equal(response.status, 201);

    const result = await response.json();
    assert.equal(result.success, true);
    beneficiaryId = result.data.id;
    assert.ok(beneficiaryId);
  });

  const idempotencyKey = `AUTOTEST-${randomUUID()}`;

  const transferBody = {
    amountPaise: 1,
    description: "Automated integration test"
  };

  let transactionId;

  await t.test("Execute synthetic transfer", async () => {
    const response = await api("/transfers", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(transferBody)
    });

    assert.equal(response.status, 201);

    const result = await response.json();
    assert.equal(result.success, true);

    transactionId = result.data.id;
    assert.ok(transactionId);
  });

  await t.test("Prevent duplicate transfer", async () => {
    const response = await api("/transfers", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(transferBody)
    });

    assert.equal(response.status, 200);

    const result = await response.json();

    assert.equal(result.duplicate, true);
    assert.equal(result.data.id, transactionId);
  });

  await t.test("Verify wallet balance changed exactly once", async () => {
    const response = await api("/wallet");
    const result = await response.json();

    assert.equal(result.data.balance_paise, initialBalance - 1);
  });

  await t.test("Verify double-entry ledger", async () => {
    const response = await api("/ledger");
    assert.equal(response.status, 200);

    const result = await response.json();

    const entries = result.data.filter(
      entry => entry.transaction_id === transactionId
    );

    assert.equal(entries.length, 2);

    const debit = entries.find(entry => entry.entry_type === "DEBIT");
    const credit = entries.find(entry => entry.entry_type === "CREDIT");

    assert.ok(debit);
    assert.ok(credit);
    assert.equal(debit.amount_paise, 1);
    assert.equal(credit.amount_paise, 1);

    const checkResponse = await api("/ledger/check");
    const check = await checkResponse.json();

    assert.equal(check.data.balanced, true);
    assert.equal(check.data.d, check.data.c);
  });

  await t.test("Reject insufficient funds", async () => {
    const response = await api("/transfers", {
      method: "POST",
      headers: {
        "Idempotency-Key": `INSUFFICIENT-${randomUUID()}`
      },
      body: JSON.stringify({
        amountPaise: 100000000,
        description: "Insufficient funds test"
      })
    });

    assert.equal(response.status, 409);
  });

  await t.test("Create transaction dispute", async () => {
    const response = await api("/disputes", {
      method: "POST",
      body: JSON.stringify({
        transactionId,
        reason: "Automated synthetic integration test dispute"
      })
    });

    assert.equal(response.status, 201);

    const result = await response.json();

    assert.equal(result.data.transactionId, transactionId);
    assert.equal(result.data.status, "OPEN");
  });

  await t.test("Verify audit trail", async () => {
    const response = await api("/audit");
    assert.equal(response.status, 200);

    const result = await response.json();
    assert.ok(Array.isArray(result.data));
    assert.ok(result.data.length > 0);
  });

  await t.test("Verify beneficiary persistence", async () => {
    const response = await api("/beneficiaries");
    assert.equal(response.status, 200);

    const result = await response.json();

    assert.ok(
      result.data.some(item => item.id === beneficiaryId)
    );
  });
});

