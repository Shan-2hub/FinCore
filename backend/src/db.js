import pg from "pg";

const { Pool } = pg;

const connectionString =
  process.env.DATABASE_URL ||
  "postgres://fincore:local-only-change-me@localhost:5432/fincore";

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 20),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 30000,
  application_name: "fincore-api"
});

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error.message);
});

export async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'CUSTOMER'
        CHECK (role IN ('CUSTOMER','SUPPORT','OPERATIONS','FINANCE_ADMIN','ADMIN')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      currency CHAR(3) NOT NULL DEFAULT 'INR',
      balance_paise BIGINT NOT NULL DEFAULT 0 CHECK (balance_paise >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, currency)
    );

    CREATE TABLE IF NOT EXISTS beneficiaries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      account_ref TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      type TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      status TEXT NOT NULL CHECK (status IN
        ('PENDING','PROCESSING','COMPLETED','FAILED','REVERSED')),
      reference TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES transactions(id),
      account TEXT NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('DEBIT','CREDIT')),
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES transactions(id),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN','UNDER_REVIEW','RESOLVED','REJECTED')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      request_hash TEXT NOT NULL,
      transaction_id TEXT UNIQUE REFERENCES transactions(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payment_events (
      id TEXT PRIMARY KEY,
      provider_event_id TEXT UNIQUE NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS fincore_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      mfa_verified_until TIMESTAMPTZ,
      reauth_until TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS fincore_mfa_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_fincore_sessions_user ON fincore_sessions(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fincore_mfa_user ON fincore_mfa_challenges(user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS payment_intents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      wallet_id TEXT NOT NULL REFERENCES wallets(id),
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      currency CHAR(3) NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL CHECK (status IN ('CREATED','SUCCEEDED','FAILED','PARTIALLY_REFUNDED','REFUNDED')),
      description TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'FINCORE_SANDBOX',
      provider_reference TEXT UNIQUE NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      request_hash TEXT NOT NULL,
      transaction_id TEXT REFERENCES transactions(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      payment_intent_id TEXT NOT NULL REFERENCES payment_intents(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      status TEXT NOT NULL CHECK (status IN ('COMPLETED','FAILED')),
      reason TEXT NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      request_hash TEXT NOT NULL,
      transaction_id TEXT NOT NULL REFERENCES transactions(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS reversals (
      id TEXT PRIMARY KEY,
      original_transaction_id TEXT NOT NULL UNIQUE REFERENCES transactions(id),
      reversal_transaction_id TEXT NOT NULL UNIQUE REFERENCES transactions(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
      reason TEXT NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS notification_outbox (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      channel TEXT NOT NULL CHECK (channel IN ('EMAIL','SMS')),
      recipient TEXT NOT NULL,
      template TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'SANDBOX_QUEUED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS signature_valid BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;
    ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS last_error TEXT;
    CREATE INDEX IF NOT EXISTS idx_payment_intents_user_created ON payment_intents(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_refunds_intent ON refunds(payment_intent_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notification_outbox(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_transactions_user_created
      ON transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ledger_transaction
      ON ledger_entries(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_audit_actor_created
      ON audit_logs(actor, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_disputes_transaction
      ON disputes(transaction_id);
  `);

  await pool.query(`
    CREATE OR REPLACE FUNCTION fincore_reject_ledger_mutation()
    RETURNS TRIGGER AS $$
    BEGIN
      RAISE EXCEPTION 'Ledger entries are immutable; post a correcting entry instead';
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS ledger_entries_no_update ON ledger_entries;
    CREATE TRIGGER ledger_entries_no_update
      BEFORE UPDATE ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION fincore_reject_ledger_mutation();

    DROP TRIGGER IF EXISTS ledger_entries_no_delete ON ledger_entries;
    CREATE TRIGGER ledger_entries_no_delete
      BEFORE DELETE ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION fincore_reject_ledger_mutation();

    CREATE OR REPLACE FUNCTION fincore_assert_transaction_balanced()
    RETURNS TRIGGER AS $$
    DECLARE
      debit_total NUMERIC;
      credit_total NUMERIC;
    BEGIN
      SELECT
        COALESCE(SUM(amount_paise) FILTER (WHERE entry_type='DEBIT'),0),
        COALESCE(SUM(amount_paise) FILTER (WHERE entry_type='CREDIT'),0)
      INTO debit_total, credit_total
      FROM ledger_entries
      WHERE transaction_id=NEW.transaction_id;

      IF debit_total <> credit_total THEN
        RAISE EXCEPTION 'Unbalanced ledger transaction %', NEW.transaction_id;
      END IF;
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS ledger_entries_balanced_per_transaction ON ledger_entries;
    CREATE CONSTRAINT TRIGGER ledger_entries_balanced_per_transaction
      AFTER INSERT ON ledger_entries
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION fincore_assert_transaction_balanced();
  `);

  await pool.query(`
    INSERT INTO users(id,name,email,password_hash,role)
    VALUES('user-demo','Demo Customer','demo@fincore.local',
           'DEMO_ONLY_NOT_A_PASSWORD','CUSTOMER')
    ON CONFLICT(email) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO wallets(id,user_id,name,currency,balance_paise)
    VALUES('wallet-demo','user-demo','Primary Wallet','INR',2500000)
    ON CONFLICT(user_id,currency) DO NOTHING
  `);

  console.log("PostgreSQL schema ready; synthetic demo account verified.");
}

export async function closeDatabase() {
  await pool.end();
}

export default pool;




