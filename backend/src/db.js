import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const dbPath = process.env.DATABASE_PATH || "./data/fincore.db";
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'CUSTOMER',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS wallets (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL,
 currency TEXT NOT NULL DEFAULT 'INR', balance_paise INTEGER NOT NULL DEFAULT 0 CHECK(balance_paise >= 0),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS beneficiaries (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL,
 account_ref TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS transactions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL,
 description TEXT NOT NULL, amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
 status TEXT NOT NULL, reference TEXT UNIQUE NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ledger_entries (
 id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, account TEXT NOT NULL,
 entry_type TEXT NOT NULL CHECK(entry_type IN ('DEBIT','CREDIT')),
 amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(transaction_id) REFERENCES transactions(id)
);
CREATE TABLE IF NOT EXISTS disputes (
 id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'OPEN', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(transaction_id) REFERENCES transactions(id)
);
CREATE TABLE IF NOT EXISTS audit_logs (
 id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
 details TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
 key TEXT PRIMARY KEY, transaction_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payment_events (
 id TEXT PRIMARY KEY, provider_event_id TEXT UNIQUE NOT NULL,
 event_type TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

const user = db.prepare("SELECT id FROM users WHERE email=?").get("demo@fincore.local");
if (!user) {
  db.prepare("INSERT INTO users(id,name,email,password_hash,role) VALUES(?,?,?,?,?)")
    .run("user-demo","Demo Customer","demo@fincore.local","DEMO_ONLY_NOT_A_PASSWORD","CUSTOMER");
  db.prepare("INSERT INTO wallets(id,user_id,name,balance_paise) VALUES(?,?,?,?)")
    .run("wallet-demo","user-demo","Primary Wallet",2500000);
}
export default db;
