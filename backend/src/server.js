import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import db, { initializeDatabase, closeDatabase } from "./db.js";

const app = express();

const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173,http://localhost:5174").split(",").map(origin => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins }));

app.use(cors({
  origin: [
    process.env.FRONTEND_URL || "http://localhost:5173",
    "http://localhost:5174"
  ]
}));

app.use("/api/webhooks/provider", express.raw({ type: "application/json", limit: "100kb" }));
app.use(express.json({ limit: "100kb" }));

const uid = () => crypto.randomUUID();
const SECRET = process.env.JWT_SECRET || "local-demo-secret-change-me";

function fail(res, status, message) {
  return res.status(status).json({ success: false, error: { message } });
}

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return fail(res, 401, "Authentication required");
  let claims;
  try { claims = jwt.verify(token, SECRET); }
  catch { return fail(res, 401, "Invalid or expired session"); }
  if (!claims.jti) return fail(res, 401, "Session is no longer valid; sign in again");
  db.query(
    "SELECT id FROM fincore_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>NOW()",
    [claims.jti, claims.sub]
  ).then(result => {
    if (!result.rows[0]) return fail(res, 401, "Session expired or revoked");
    req.user = claims;
    next();
  }).catch(next);
}

function role(...roles) {
  return (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : fail(res, 403, "Insufficient role");
}

function requireSensitiveAuth(req, res, next) {
  db.query(
    `SELECT mfa_verified_until,reauth_until FROM fincore_sessions WHERE id=$1 AND user_id=$2`,
    [req.user.jti, req.user.sub]
  ).then(result => {
    const session = result.rows[0];
    if (!session || !session.mfa_verified_until || new Date(session.mfa_verified_until) <= new Date()) {
      return fail(res, 403, "MFA verification required for this sensitive action");
    }
    if (!session.reauth_until || new Date(session.reauth_until) <= new Date()) {
      return fail(res, 403, "Recent reauthentication required for this sensitive action");
    }
    next();
  }).catch(next);
}
function asyncRoute(handler) {
  return (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);
}

async function audit(actor, action, details, queryable = db) {
  await queryable.query(
    `INSERT INTO audit_logs(id,actor,action,details)
     VALUES($1,$2,$3,$4::jsonb)`,
    [uid(), actor, action, JSON.stringify(details ?? {})]
  );
}

function numberMoney(row) {
  if (!row) return row;
  return {
    ...row,
    ...(row.balance_paise !== undefined
      ? { balance_paise: Number(row.balance_paise) }
      : {}),
    ...(row.amount_paise !== undefined
      ? { amount_paise: Number(row.amount_paise) }
      : {})
  };
}

function numberRows(rows) {
  return rows.map(numberMoney);
}

const demoLogin = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

app.get("/api/health", asyncRoute(async (_req, res) => {
  await db.query("SELECT 1");
  res.json({
    success: true,
    service: "FinCore API",
    status: "healthy",
    database: "postgresql",
    mode: "synthetic-demo"
  });
}));

app.post("/api/auth/demo-login", asyncRoute(async (req, res) => {
  const parsed = demoLogin.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Valid email and password are required");

  if (
    parsed.data.email !== "demo@fincore.local" ||
    !verifyDemoPassword(parsed.data.password)
  ) {
    return fail(res, 401, "Demo credentials are invalid");
  }

  const result = await db.query(
    "SELECT id,name,email,role FROM users WHERE email=$1",
    [parsed.data.email]
  );
  const user = result.rows[0];
  if (!user) return fail(res, 401, "Demo user is not configured");

  const sessionId = uid();
  const token = jwt.sign(
    { sub: user.id, name: user.name, email: user.email, role: user.role, jti: sessionId },
    SECRET,
    { expiresIn: "4h" }
  );
  const claims = jwt.decode(token);
  await db.query(
    "INSERT INTO fincore_sessions(id,user_id,expires_at) VALUES($1,$2,to_timestamp($3))",
    [sessionId, user.id, claims.exp]
  );
  await audit(user.id, "SESSION_CREATED", { sessionId });

  res.json({ success: true, data: { token, user, sessionId, expiresIn: 14400 } });
}));

app.get("/api/dashboard", auth, asyncRoute(async (req, res) => {
  const [walletResult, txResult, countResult] = await Promise.all([
    db.query(
      "SELECT id,name,currency,balance_paise FROM wallets WHERE user_id=$1",
      [req.user.sub]
    ),
    db.query(
      "SELECT * FROM transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8",
      [req.user.sub]
    ),
    db.query(
      "SELECT COUNT(*)::int AS n FROM transactions WHERE user_id=$1",
      [req.user.sub]
    )
  ]);

  res.json({
    success: true,
    data: {
      wallet: numberMoney(walletResult.rows[0]),
      transactions: numberRows(txResult.rows),
      totalTransactions: countResult.rows[0].n,
      simulated: true
    }
  });
}));

app.get("/api/wallet", auth, asyncRoute(async (req, res) => {
  const result = await db.query(
    "SELECT id,name,currency,balance_paise FROM wallets WHERE user_id=$1",
    [req.user.sub]
  );
  res.json({ success: true, data: numberMoney(result.rows[0] || null) });
}));

app.get("/api/transactions", auth, asyncRoute(async (req, res) => {
  const result = await db.query(
    "SELECT * FROM transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
    [req.user.sub]
  );
  res.json({ success: true, data: numberRows(result.rows) });
}));

app.get("/api/beneficiaries", auth, asyncRoute(async (req, res) => {
  const result = await db.query(
    "SELECT * FROM beneficiaries WHERE user_id=$1 ORDER BY created_at DESC",
    [req.user.sub]
  );
  res.json({ success: true, data: result.rows });
}));

app.post("/api/beneficiaries", auth, asyncRoute(async (req, res) => {
  const schema = z.object({
    name: z.string().trim().min(2).max(80),
    accountRef: z.string().trim().min(4).max(40)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "Name and account reference are invalid");

  const id = uid();
  await db.query(
    `INSERT INTO beneficiaries(id,user_id,name,account_ref)
     VALUES($1,$2,$3,$4)`,
    [id, req.user.sub, parsed.data.name, parsed.data.accountRef]
  );
  await audit(req.user.sub, "BENEFICIARY_CREATED", {
    id,
    name: parsed.data.name
  });

  res.status(201).json({
    success: true,
    data: {
      id,
      name: parsed.data.name,
      account_ref: parsed.data.accountRef
    }
  });
}));

const transferSchema = z.object({
  amountPaise: z.number().int().positive().max(100000000),
  description: z.string().trim().min(2).max(120).default("Wallet transfer")
});

app.post("/api/transfers", auth, asyncRoute(async (req, res) => {
  const parsed = transferSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "Amount must be a positive integer in paise and description must be valid");
  }

  const key = String(req.headers["idempotency-key"] || "");
  if (key.length < 8 || key.length > 100) {
    return fail(res, 400, "Provide an Idempotency-Key header (8–100 characters)");
  }

  const requestHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      amountPaise: parsed.data.amountPaise,
      description: parsed.data.description
    }))
    .digest("hex");

  const client = await db.connect();
  let committed = false;

  try {
    await client.query("BEGIN");

    // The unique key serializes simultaneous requests using the same key.
    await client.query(
      `INSERT INTO idempotency_keys(key,request_hash)
       VALUES($1,$2) ON CONFLICT(key) DO NOTHING`,
      [key, requestHash]
    );

    const idemResult = await client.query(
      `SELECT key,request_hash,transaction_id
       FROM idempotency_keys WHERE key=$1 FOR UPDATE`,
      [key]
    );
    const idem = idemResult.rows[0];

    if (idem.request_hash !== requestHash) {
      await client.query("ROLLBACK");
      return fail(res, 409, "Idempotency key was already used with a different request");
    }

    if (idem.transaction_id) {
      const existing = await client.query(
        "SELECT * FROM transactions WHERE id=$1",
        [idem.transaction_id]
      );
      await client.query("COMMIT");
      committed = true;
      return res.json({
        success: true,
        duplicate: true,
        data: numberMoney(existing.rows[0])
      });
    }

    // Row lock prevents concurrent debits from overspending the same wallet.
    const walletResult = await client.query(
      "SELECT * FROM wallets WHERE user_id=$1 AND currency='INR' FOR UPDATE",
      [req.user.sub]
    );
    const wallet = walletResult.rows[0];

    if (!wallet) {
      await client.query("ROLLBACK");
      return fail(res, 404, "Wallet not found");
    }

    if (BigInt(wallet.balance_paise) < BigInt(parsed.data.amountPaise)) {
      await client.query("ROLLBACK");
      return fail(res, 409, "Insufficient wallet balance");
    }

    const txid = uid();
    const reference = `FC-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await client.query(
      `UPDATE wallets
       SET balance_paise=balance_paise-$1
       WHERE id=$2 AND balance_paise >= $1`,
      [parsed.data.amountPaise, wallet.id]
    );

    await client.query(
      `INSERT INTO transactions
       (id,user_id,type,description,amount_paise,status,reference)
       VALUES($1,$2,'TRANSFER',$3,$4,'COMPLETED',$5)`,
      [txid, req.user.sub, parsed.data.description, parsed.data.amountPaise, reference]
    );

    // Every transfer posts equal debit and credit entries in the same DB transaction.
    await client.query(
      `INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise)
       VALUES($1,$2,'CUSTOMER_WALLET','DEBIT',$3),
             ($4,$2,'TRANSFER_CLEARING','CREDIT',$3)`,
      [uid(), txid, parsed.data.amountPaise, uid()]
    );

    await client.query(
      "UPDATE idempotency_keys SET transaction_id=$1 WHERE key=$2",
      [txid, key]
    );

    await audit(req.user.sub, "TRANSFER_COMPLETED", {
      transactionId: txid,
      amountPaise: parsed.data.amountPaise,
      reference
    }, client);

    await client.query("COMMIT");
    committed = true;

    const result = await db.query(
      "SELECT * FROM transactions WHERE id=$1",
      [txid]
    );
    res.status(201).json({ success: true, data: numberMoney(result.rows[0]) });
  } catch (error) {
    if (!committed) {
      try { await client.query("ROLLBACK"); } catch {}
    }
    if (error.code === "23505") {
      return fail(res, 409, "Duplicate transaction reference; retry safely with the same idempotency key");
    }
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/ledger", auth, asyncRoute(async (req, res) => {
  const result = await db.query(
    `SELECT le.* FROM ledger_entries le
     JOIN transactions t ON t.id=le.transaction_id
     WHERE t.user_id=$1 ORDER BY le.created_at DESC`,
    [req.user.sub]
  );
  res.json({ success: true, data: numberRows(result.rows) });
}));

app.get("/api/ledger/check", auth, asyncRoute(async (_req, res) => {
  const result = await db.query(`
    SELECT
      COALESCE(SUM(amount_paise) FILTER (WHERE entry_type='DEBIT'),0)::text AS d,
      COALESCE(SUM(amount_paise) FILTER (WHERE entry_type='CREDIT'),0)::text AS c
    FROM ledger_entries
  `);
  const d = result.rows[0].d;
  const c = result.rows[0].c;
  res.json({
    success: true,
    data: { d: Number(d), c: Number(c), balanced: BigInt(d) === BigInt(c) }
  });
}));

app.get("/api/disputes", auth, asyncRoute(async (req, res) => {
  const result = await db.query(
    `SELECT d.* FROM disputes d
     JOIN transactions t ON t.id=d.transaction_id
     WHERE t.user_id=$1 ORDER BY d.created_at DESC`,
    [req.user.sub]
  );
  res.json({ success: true, data: result.rows });
}));

app.post("/api/disputes", auth, asyncRoute(async (req, res) => {
  const parsed = z.object({
    transactionId: z.string().min(1),
    reason: z.string().trim().min(5).max(500)
  }).safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, "Transaction ID and a reason of at least 5 characters are required");
  }

  const tx = await db.query(
    "SELECT id FROM transactions WHERE id=$1 AND user_id=$2",
    [parsed.data.transactionId, req.user.sub]
  );
  if (!tx.rows[0]) return fail(res, 404, "Transaction not found");

  const id = uid();
  await db.query(
    "INSERT INTO disputes(id,transaction_id,reason) VALUES($1,$2,$3)",
    [id, tx.rows[0].id, parsed.data.reason]
  );
  await audit(req.user.sub, "DISPUTE_OPENED", {
    id,
    transactionId: tx.rows[0].id
  });

  res.status(201).json({
    success: true,
    data: { id, ...parsed.data, status: "OPEN" }
  });
}));

app.get("/api/audit", auth, asyncRoute(async (req, res) => {
  const privileged = ["OPERATIONS", "FINANCE_ADMIN", "ADMIN"].includes(req.user.role);
  const result = privileged
    ? await db.query("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200")
    : await db.query(
        "SELECT * FROM audit_logs WHERE actor=$1 ORDER BY created_at DESC LIMIT 200",
        [req.user.sub]
      );
  res.json({ success: true, data: result.rows });
}));

// Synthetic provider-event endpoint. This is not a real provider integration.
app.post("/api/provider/events", auth, role("OPERATIONS", "FINANCE_ADMIN", "ADMIN"),
  asyncRoute(async (req, res) => {
    const parsed = z.object({
      providerEventId: z.string().min(4).max(150),
      eventType: z.string().min(3).max(100),
      payload: z.record(z.any()).default({})
    }).safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "Invalid provider event");

    const existing = await db.query(
      "SELECT id FROM payment_events WHERE provider_event_id=$1",
      [parsed.data.providerEventId]
    );
    if (existing.rows[0]) {
      return res.json({
        success: true,
        duplicate: true,
        data: existing.rows[0]
      });
    }

    const id = uid();
    try {
      await db.query(
        `INSERT INTO payment_events
         (id,provider_event_id,event_type,status,payload)
         VALUES($1,$2,$3,'RECEIVED',$4::jsonb)`,
        [
          id,
          parsed.data.providerEventId,
          parsed.data.eventType,
          JSON.stringify(parsed.data.payload)
        ]
      );
    } catch (error) {
      if (error.code === "23505") {
        const duplicate = await db.query(
          "SELECT id FROM payment_events WHERE provider_event_id=$1",
          [parsed.data.providerEventId]
        );
        return res.json({ success: true, duplicate: true, data: duplicate.rows[0] });
      }
      throw error;
    }

    await audit(req.user.sub, "PROVIDER_EVENT_RECEIVED", {
      id,
      eventType: parsed.data.eventType
    });

    res.status(201).json({
      success: true,
      data: { id, status: "RECEIVED", simulated: true }
    });
  })
);

// A04_A12_SECURITY_CONSISTENCY
const demoPasswordHash = "080c3840f65c1f2eb5c0e5af1d7f5126bc33b9ed06acdde4781b68e9483e7e48aef8e7ef4d272a1eb6176c9453c154d8307926bacbdc392209fc011e8c75a3c2";
function verifyDemoPassword(candidate) {
  const actual = crypto.scryptSync(String(candidate), "fincore-demo-v1", 64);
  const expected = Buffer.from(demoPasswordHash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

app.post("/api/auth/mfa/challenge", auth, asyncRoute(async (req,res)=>{
  const code=String(crypto.randomInt(0,1000000)).padStart(6,"0");
  const id=uid();
  const codeHash=crypto.createHash("sha256").update(`${req.user.sub}:${id}:${code}`).digest("hex");
  await db.query(
    "INSERT INTO fincore_mfa_challenges(id,user_id,code_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '5 minutes')",
    [id,req.user.sub,codeHash]
  );
  await audit(req.user.sub,"MFA_CHALLENGE_CREATED",{challengeId:id});
  res.status(201).json({
    success:true,
    data:{challengeId:id,expiresInSeconds:300,mode:"simulation",simulationCode:code,
      notice:"The code is returned only for this local educational simulation; do not use this pattern in production."}
  });
}));

app.post("/api/auth/mfa/verify", auth, asyncRoute(async(req,res)=>{
  const parsed=z.object({challengeId:z.string().uuid(),code:z.string().regex(/^\d{6}$/)}).safeParse(req.body);
  if(!parsed.success)return fail(res,400,"A valid challenge ID and six-digit code are required");
  const hash=crypto.createHash("sha256").update(`${req.user.sub}:${parsed.data.challengeId}:${parsed.data.code}`).digest("hex");
  const result=await db.query(
    `UPDATE fincore_mfa_challenges SET used_at=NOW()
     WHERE id=$1 AND user_id=$2 AND code_hash=$3 AND used_at IS NULL AND expires_at>NOW()
     RETURNING id`,
    [parsed.data.challengeId,req.user.sub,hash]
  );
  if(!result.rows[0])return fail(res,401,"MFA code is invalid, expired, or already used");
  await db.query("UPDATE fincore_sessions SET mfa_verified_until=NOW()+INTERVAL '10 minutes' WHERE id=$1",[req.user.jti]);
  await audit(req.user.sub,"MFA_VERIFIED",{challengeId:parsed.data.challengeId});
  res.json({success:true,data:{verified:true,validForSeconds:600}});
}));

app.post("/api/auth/reauthenticate", auth, asyncRoute(async(req,res)=>{
  const parsed=z.object({password:z.string().min(1).max(200)}).safeParse(req.body);
  if(!parsed.success||!verifyDemoPassword(parsed.data.password))return fail(res,401,"Reauthentication failed");
  await db.query("UPDATE fincore_sessions SET reauth_until=NOW()+INTERVAL '5 minutes' WHERE id=$1",[req.user.jti]);
  await audit(req.user.sub,"SENSITIVE_ACTION_REAUTHENTICATED",{sessionId:req.user.jti});
  res.json({success:true,data:{reauthenticated:true,validForSeconds:300}});
}));

app.get("/api/auth/sessions",auth,asyncRoute(async(req,res)=>{
  const result=await db.query(
    "SELECT id,created_at,expires_at,revoked_at,mfa_verified_until,reauth_until FROM fincore_sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 25",
    [req.user.sub]
  );
  res.json({success:true,data:result.rows});
}));

app.post("/api/auth/logout",auth,asyncRoute(async(req,res)=>{
  await db.query("UPDATE fincore_sessions SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL",[req.user.jti,req.user.sub]);
  await audit(req.user.sub,"SESSION_REVOKED",{sessionId:req.user.jti});
  res.json({success:true,data:{revoked:true}});
}));
// A02_A08_PAYMENT_LIFECYCLE
const paymentAmount = z.number().int().positive().max(100000000);
const requiredIdempotencyKey = (req) => String(req.headers["idempotency-key"] || "");
const hashBody = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function queueSandboxNotifications(client, userId, template, payload) {
  const user = await client.query("SELECT email FROM users WHERE id=$1", [userId]);
  const email = user.rows[0]?.email || "demo@fincore.local";
  for (const [channel, recipient] of [["EMAIL", email], ["SMS", "SANDBOX-MOBILE-NOT-CONFIGURED"]]) {
    await client.query(
      `INSERT INTO notification_outbox(id,user_id,channel,recipient,template,payload)
       VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
      [uid(), userId, channel, recipient, template, JSON.stringify(payload)]
    );
  }
}

async function completePaymentIntent(intentId) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query("SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE", [intentId]);
    const intent = found.rows[0];
    if (!intent) throw Object.assign(new Error("Payment intent not found"), { statusCode: 404 });
    if (intent.status === "SUCCEEDED" || intent.status === "PARTIALLY_REFUNDED" || intent.status === "REFUNDED") {
      await client.query("COMMIT");
      return { duplicate: true, transactionId: intent.transaction_id };
    }
    if (intent.status !== "CREATED") throw Object.assign(new Error("Payment intent cannot be confirmed"), { statusCode: 409 });
    const walletResult = await client.query("SELECT * FROM wallets WHERE id=$1 AND user_id=$2 FOR UPDATE", [intent.wallet_id, intent.user_id]);
    if (!walletResult.rows[0]) throw Object.assign(new Error("Wallet not found"), { statusCode: 404 });
    const txid = uid();
    const reference = `PAY-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    await client.query("UPDATE wallets SET balance_paise=balance_paise+$1 WHERE id=$2", [intent.amount_paise, intent.wallet_id]);
    await client.query(
      `INSERT INTO transactions(id,user_id,type,description,amount_paise,status,reference)
       VALUES($1,$2,'PAYMENT',$3,$4,'COMPLETED',$5)`,
      [txid, intent.user_id, intent.description, intent.amount_paise, reference]
    );
    await client.query(
      `INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise)
       VALUES($1,$2,'PAYMENT_CLEARING','DEBIT',$3),($4,$2,'CUSTOMER_WALLET','CREDIT',$3)`,
      [uid(), txid, intent.amount_paise, uid()]
    );
    await client.query(
      "UPDATE payment_intents SET status='SUCCEEDED',transaction_id=$1,updated_at=NOW() WHERE id=$2",
      [txid, intent.id]
    );
    await queueSandboxNotifications(client, intent.user_id, "PAYMENT_SUCCEEDED", { intentId: intent.id, amountPaise: Number(intent.amount_paise) });
    await audit(intent.user_id, "PAYMENT_INTENT_SUCCEEDED", { intentId: intent.id, transactionId: txid }, client);
    await client.query("COMMIT");
    return { duplicate: false, transactionId: txid };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally { client.release(); }
}

app.post("/api/payment-intents", auth, asyncRoute(async (req,res) => {
  const parsed = z.object({ amountPaise: paymentAmount, description: z.string().trim().min(2).max(120).default("Wallet top-up") }).safeParse(req.body);
  if (!parsed.success) return fail(res,400,"A positive integer amount in paise and a valid description are required");
  const key = requiredIdempotencyKey(req);
  if (key.length < 8 || key.length > 100) return fail(res,400,"Provide an Idempotency-Key header (8–100 characters)");
  const requestHash = hashBody(parsed.data);
  const wallet = await db.query("SELECT id FROM wallets WHERE user_id=$1 AND currency='INR'",[req.user.sub]);
  if (!wallet.rows[0]) return fail(res,404,"Wallet not found");
  const id = uid(), providerReference = `SBX-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const inserted = await db.query(
    `INSERT INTO payment_intents(id,user_id,wallet_id,amount_paise,status,description,provider_reference,idempotency_key,request_hash)
     VALUES($1,$2,$3,$4,'CREATED',$5,$6,$7,$8) ON CONFLICT(idempotency_key) DO NOTHING RETURNING *`,
    [id,req.user.sub,wallet.rows[0].id,parsed.data.amountPaise,parsed.data.description,providerReference,key,requestHash]
  );
  if (!inserted.rows[0]) {
    const prior = await db.query("SELECT * FROM payment_intents WHERE idempotency_key=$1",[key]);
    if (!prior.rows[0] || prior.rows[0].request_hash !== requestHash) return fail(res,409,"Idempotency key was already used with a different request");
    return res.json({success:true,duplicate:true,data:inserted.rows[0] || prior.rows[0],mode:"sandbox"});
  }
  await audit(req.user.sub,"PAYMENT_INTENT_CREATED",{intentId:id,amountPaise:parsed.data.amountPaise});
  res.status(201).json({success:true,data:inserted.rows[0],mode:"sandbox",notice:"Local payment-provider sandbox; no real payment is initiated."});
}));

app.post("/api/payment-intents/:id/confirm", auth, asyncRoute(async(req,res)=>{
  const owned = await db.query("SELECT id FROM payment_intents WHERE id=$1 AND user_id=$2",[req.params.id,req.user.sub]);
  if (!owned.rows[0]) return fail(res,404,"Payment intent not found");
  const result = await completePaymentIntent(req.params.id);
  const intent = await db.query("SELECT * FROM payment_intents WHERE id=$1",[req.params.id]);
  res.json({success:true,duplicate:result.duplicate,data:intent.rows[0],mode:"sandbox"});
}));

app.post("/api/payment-intents/:id/refunds", auth, requireSensitiveAuth, asyncRoute(async(req,res)=>{
  const parsed = z.object({amountPaise:paymentAmount,reason:z.string().trim().min(3).max(250)}).safeParse(req.body);
  if (!parsed.success) return fail(res,400,"Refund amount and reason are invalid");
  const key = requiredIdempotencyKey(req);
  if (key.length < 8 || key.length > 100) return fail(res,400,"Provide an Idempotency-Key header (8–100 characters)");
  const requestHash = hashBody({intentId:req.params.id,...parsed.data});
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const prior = await client.query("SELECT * FROM refunds WHERE idempotency_key=$1 FOR UPDATE",[key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_hash !== requestHash) { await client.query("ROLLBACK"); return fail(res,409,"Idempotency key conflict"); }
      await client.query("COMMIT"); return res.json({success:true,duplicate:true,data:prior.rows[0]});
    }
    const ir = await client.query("SELECT * FROM payment_intents WHERE id=$1 AND user_id=$2 FOR UPDATE",[req.params.id,req.user.sub]);
    const intent = ir.rows[0];
    if (!intent || !intent.transaction_id) { await client.query("ROLLBACK"); return fail(res,404,"Completed payment intent not found"); }
    if (!["SUCCEEDED","PARTIALLY_REFUNDED"].includes(intent.status)) { await client.query("ROLLBACK"); return fail(res,409,"Payment is not refundable"); }
    const total = await client.query("SELECT COALESCE(SUM(amount_paise),0)::text AS n FROM refunds WHERE payment_intent_id=$1 AND status='COMPLETED'",[intent.id]);
    if (BigInt(total.rows[0].n)+BigInt(parsed.data.amountPaise)>BigInt(intent.amount_paise)) { await client.query("ROLLBACK"); return fail(res,409,"Refund exceeds remaining captured amount"); }
    const wallet = await client.query("SELECT * FROM wallets WHERE id=$1 FOR UPDATE",[intent.wallet_id]);
    if (BigInt(wallet.rows[0].balance_paise)<BigInt(parsed.data.amountPaise)) { await client.query("ROLLBACK"); return fail(res,409,"Insufficient wallet balance to fund refund"); }
    const txid=uid(), refundId=uid(), reference=`RFD-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    await client.query("UPDATE wallets SET balance_paise=balance_paise-$1 WHERE id=$2",[parsed.data.amountPaise,intent.wallet_id]);
    await client.query("INSERT INTO transactions(id,user_id,type,description,amount_paise,status,reference) VALUES($1,$2,'REFUND',$3,$4,'COMPLETED',$5)",[txid,req.user.sub,parsed.data.reason,parsed.data.amountPaise,reference]);
    await client.query("INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise) VALUES($1,$2,'CUSTOMER_WALLET','DEBIT',$3),($4,$2,'PAYMENT_CLEARING','CREDIT',$3)",[uid(),txid,parsed.data.amountPaise,uid()]);
    const refund = await client.query(
      `INSERT INTO refunds(id,payment_intent_id,user_id,amount_paise,status,reason,idempotency_key,request_hash,transaction_id)
       VALUES($1,$2,$3,$4,'COMPLETED',$5,$6,$7,$8) RETURNING *`,
      [refundId,intent.id,req.user.sub,parsed.data.amountPaise,parsed.data.reason,key,requestHash,txid]);
    const newTotal=BigInt(total.rows[0].n)+BigInt(parsed.data.amountPaise);
    await client.query("UPDATE payment_intents SET status=$1,updated_at=NOW() WHERE id=$2",[newTotal===BigInt(intent.amount_paise)?"REFUNDED":"PARTIALLY_REFUNDED",intent.id]);
    await queueSandboxNotifications(client,req.user.sub,"REFUND_COMPLETED",{refundId,amountPaise:parsed.data.amountPaise});
    await audit(req.user.sub,"REFUND_COMPLETED",{refundId,intentId:intent.id,amountPaise:parsed.data.amountPaise},client);
    await client.query("COMMIT");
    res.status(201).json({success:true,data:refund.rows[0]});
  } catch(error) { try{await client.query("ROLLBACK")}catch{}; if(error.code==="23505") return fail(res,409,"Duplicate refund request"); throw error; }
  finally { client.release(); }
}));

app.post("/api/transfers/:id/reverse", auth, requireSensitiveAuth, asyncRoute(async(req,res)=>{
  const parsed=z.object({reason:z.string().trim().min(3).max(250).default("Customer-requested reversal")}).safeParse(req.body);
  if(!parsed.success) return fail(res,400,"A valid reversal reason is required");
  const key=requiredIdempotencyKey(req);
  if(key.length<8||key.length>100) return fail(res,400,"Provide an Idempotency-Key header (8–100 characters)");
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const prior=await client.query("SELECT * FROM reversals WHERE idempotency_key=$1 FOR UPDATE",[key]);
    if(prior.rows[0]){await client.query("COMMIT");return res.json({success:true,duplicate:true,data:prior.rows[0]})}
    const tr=await client.query("SELECT * FROM transactions WHERE id=$1 AND user_id=$2 FOR UPDATE",[req.params.id,req.user.sub]);
    const original=tr.rows[0];
    if(!original){await client.query("ROLLBACK");return fail(res,404,"Transfer not found")}
    if(original.type!=="TRANSFER"||original.status!=="COMPLETED"){await client.query("ROLLBACK");return fail(res,409,"Only a completed transfer can be reversed")}
    const wallet=await client.query("SELECT * FROM wallets WHERE user_id=$1 AND currency='INR' FOR UPDATE",[req.user.sub]);
    const reversalTx=uid(), reversalId=uid(), reference=`REV-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    await client.query("UPDATE wallets SET balance_paise=balance_paise+$1 WHERE id=$2",[original.amount_paise,wallet.rows[0].id]);
    await client.query("INSERT INTO transactions(id,user_id,type,description,amount_paise,status,reference) VALUES($1,$2,'REVERSAL',$3,$4,'COMPLETED',$5)",[reversalTx,req.user.sub,parsed.data.reason,original.amount_paise,reference]);
    await client.query("INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise) VALUES($1,$2,'TRANSFER_CLEARING','DEBIT',$3),($4,$2,'CUSTOMER_WALLET','CREDIT',$3)",[uid(),reversalTx,original.amount_paise,uid()]);
    await client.query("UPDATE transactions SET status='REVERSED' WHERE id=$1",[original.id]);
    const result=await client.query("INSERT INTO reversals(id,original_transaction_id,reversal_transaction_id,user_id,amount_paise,reason,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[reversalId,original.id,reversalTx,req.user.sub,original.amount_paise,parsed.data.reason,key]);
    await queueSandboxNotifications(client,req.user.sub,"TRANSFER_REVERSED",{transactionId:original.id,amountPaise:Number(original.amount_paise)});
    await audit(req.user.sub,"TRANSFER_REVERSED",{transactionId:original.id,reversalTransactionId:reversalTx},client);
    await client.query("COMMIT");
    res.status(201).json({success:true,data:result.rows[0]});
  }catch(error){try{await client.query("ROLLBACK")}catch{};if(error.code==="23505")return fail(res,409,"Transfer has already been reversed");throw error}
  finally{client.release()}
}));

app.get("/api/statements",auth,asyncRoute(async(req,res)=>{
  const from=req.query.from?new Date(String(req.query.from)):new Date(Date.now()-30*86400000);
  const to=req.query.to?new Date(String(req.query.to)):new Date();
  if(Number.isNaN(from.getTime())||Number.isNaN(to.getTime())||from>to||to-from>366*86400000)return fail(res,400,"Use valid from/to dates spanning no more than 366 days");
  const result=await db.query("SELECT id,type,description,amount_paise,status,reference,created_at FROM transactions WHERE user_id=$1 AND created_at >= $2 AND created_at <= $3 ORDER BY created_at",[req.user.sub,from.toISOString(),to.toISOString()]);
  if(String(req.query.format||"json").toLowerCase()==="csv"){
    const fields=["id","type","description","amount_paise","status","reference","created_at"];
    const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
    const csv=[fields.join(","),...result.rows.map(row=>fields.map(f=>quote(row[f])).join(","))].join("\r\n");
    res.setHeader("Content-Type","text/csv; charset=utf-8");res.setHeader("Content-Disposition",'attachment; filename="fincore-statement.csv"');return res.send(csv);
  }
  res.json({success:true,data:result.rows,period:{from:from.toISOString(),to:to.toISOString()},simulated:true});
}));

app.get("/api/notifications",auth,asyncRoute(async(req,res)=>{
  const result=await db.query("SELECT id,channel,recipient,template,payload,status,created_at FROM notification_outbox WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",[req.user.sub]);
  res.json({success:true,data:result.rows,mode:"sandbox-outbox"});
}));

// Public provider webhook: HMAC-SHA256 over the exact raw request bytes.
app.post("/api/webhooks/provider",asyncRoute(async(req,res)=>{
  if(!Buffer.isBuffer(req.body))return fail(res,400,"Webhook must use application/json raw body");
  const supplied=String(req.headers["x-fincore-signature"]||"").replace(/^sha256=/i,"").toLowerCase();
  const expected=crypto.createHmac("sha256",process.env.PROVIDER_WEBHOOK_SECRET||"local-provider-webhook-secret-change-me").update(req.body).digest("hex");
  const a=Buffer.from(supplied,"hex"),b=Buffer.from(expected,"hex");
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return fail(res,401,"Invalid webhook signature");
  let event;try{event=JSON.parse(req.body.toString("utf8"))}catch{return fail(res,400,"Malformed webhook JSON")}
  const parsed=z.object({id:z.string().min(4).max(150),type:z.string().min(3).max(100),data:z.object({intentId:z.string().optional()}).default({})}).safeParse(event);
  if(!parsed.success)return fail(res,400,"Invalid provider event schema");
  const e=parsed.data;
  const inserted=await db.query(
    `INSERT INTO payment_events(id,provider_event_id,event_type,status,payload,signature_valid)
     VALUES($1,$2,$3,'RECEIVED',$4::jsonb,TRUE) ON CONFLICT(provider_event_id) DO NOTHING RETURNING id`,
    [uid(),e.id,e.type,JSON.stringify(event)]);
  if(!inserted.rows[0]){
    const prior=await db.query("SELECT status FROM payment_events WHERE provider_event_id=$1",[e.id]);
    if(prior.rows[0]?.status==="PROCESSED"||prior.rows[0]?.status==="IGNORED")return res.json({success:true,duplicate:true,eventId:e.id});
  }
  try{
    if(e.type==="payment.succeeded"&&e.data.intentId)await completePaymentIntent(e.data.intentId);
    else if(e.type==="payment.failed"&&e.data.intentId)await db.query("UPDATE payment_intents SET status='FAILED',updated_at=NOW() WHERE id=$1 AND status='CREATED'",[e.data.intentId]);
    await db.query("UPDATE payment_events SET status=$1,processed_at=NOW(),last_error=NULL WHERE provider_event_id=$2",[["payment.succeeded","payment.failed"].includes(e.type)?"PROCESSED":"IGNORED",e.id]);
    res.json({success:true,duplicate:false,eventId:e.id,status:"PROCESSED"});
  }catch(error){
    await db.query("UPDATE payment_events SET status='FAILED',last_error=$1 WHERE provider_event_id=$2",[String(error.message).slice(0,250),e.id]);
    return fail(res,error.statusCode||500,error.statusCode?error.message:"Webhook processing failed; provider may retry");
  }
}));

app.get("/api/operations/reconciliation",auth,role("OPERATIONS","FINANCE_ADMIN","ADMIN"),asyncRoute(async(_req,res)=>{
  const result=await db.query(`
    SELECT
      COUNT(*)::int AS total_intents,
      COUNT(*) FILTER(WHERE status='SUCCEEDED')::int AS succeeded,
      COUNT(*) FILTER(WHERE status='FAILED')::int AS failed,
      COUNT(*) FILTER(WHERE status='CREATED')::int AS pending,
      COUNT(*) FILTER(WHERE status IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') AND transaction_id IS NULL)::int AS missing_capture_transaction
    FROM payment_intents`);
  const events=await db.query("SELECT status,COUNT(*)::int AS count FROM payment_events GROUP BY status ORDER BY status");
  res.json({success:true,data:{intents:result.rows[0],providerEvents:events.rows,mode:"sandbox-reconciliation"}});
}));

app.use((err, _req, res, _next) => {
  console.error("Request failed:", err.message);
  res.status(500).json({
    success: false,
    error: { message: "Internal server error" }
  });
});

const port = Number(process.env.PORT || 5000);
let server;

async function start() {
  await initializeDatabase();
  server = app.listen(port, () => {
    console.log(`FinCore API listening at http://localhost:${port}`);
  });
}

async function shutdown(signal) {
  console.log(`${signal} received; shutting down FinCore API`);
  if (server) {
    await new Promise(resolve => server.close(resolve));
  }
  await closeDatabase();
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

start().catch(error => {
  console.error("FinCore startup failed:", error);
  process.exit(1);
});


