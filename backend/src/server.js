import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import db, { initializeDatabase, closeDatabase } from "./db.js";

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:5173" }));
app.use(express.json({ limit: "100kb" }));

const uid = () => crypto.randomUUID();
const SECRET = process.env.JWT_SECRET || "local-demo-secret-change-me";

function fail(res, status, message) {
  return res.status(status).json({ success: false, error: { message } });
}

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return fail(res, 401, "Authentication required");
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    return fail(res, 401, "Invalid or expired session");
  }
}

function role(...roles) {
  return (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : fail(res, 403, "Insufficient role");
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
    parsed.data.password !== "demo123"
  ) {
    return fail(res, 401, "Demo credentials are invalid");
  }

  const result = await db.query(
    "SELECT id,name,email,role FROM users WHERE email=$1",
    [parsed.data.email]
  );
  const user = result.rows[0];
  if (!user) return fail(res, 401, "Demo user is not configured");

  const token = jwt.sign(
    { sub: user.id, name: user.name, email: user.email, role: user.role },
    SECRET,
    { expiresIn: "4h" }
  );

  res.json({ success: true, data: { token, user } });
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
