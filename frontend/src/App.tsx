import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import axios, { AxiosError } from "axios";

import {
  Activity,
  ArrowLeftRight,
  Bell,
  Download,
  FileText,
  LayoutDashboard,
  Landmark,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  Wallet,
  X,
  CircleAlert,
  type LucideIcon,
} from "lucide-react";


const API = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/$/, "");
const ANALYTICS = (import.meta.env.VITE_ANALYTICS_URL || "http://localhost:8001").replace(/\/$/, "");
type User = { id: string; name: string; email: string; role: string };
type Tx = { id: string; type: string; description: string; amount_paise: number; status: string; reference: string; created_at: string };
type WalletData = { id: string; name: string; currency: string; balance_paise: number };
type Beneficiary = { id: string; name: string; account_ref: string };
type Dispute = { id: string; transaction_id: string; reason: string; status: string; created_at: string };
type Entry = { id: string; transaction_id: string; account: string; entry_type: string; amount_paise: number; created_at: string };
type Event = { id: string; actor: string; action: string; created_at: string };
const ops = (role = "") => ["OPERATIONS", "FINANCE_ADMIN", "ADMIN"].includes(role.toUpperCase());
const cash = (p = 0, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format((Number(p) || 0) / 100);
const when = (v?: string) => v ? new Date(v).toLocaleString("en-IN") : "—";
const errText = (e: unknown) => {
  const x = e as AxiosError<{ error?: { message?: string }; detail?: string }>;
  return x.response?.data?.error?.message || x.response?.data?.detail || x.message || "Request failed";
};

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("fincore_token") || "");
  const [user, setUser] = useState<User | null>(() => { try { return JSON.parse(localStorage.getItem("fincore_user") || "null"); } catch { return null; } });
  const [page, setPage] = useState("Overview");
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [ledger, setLedger] = useState<Entry[]>([]);
  const [ledgerCheck, setLedgerCheck] = useState<{ balanced: boolean; d: number; c: number } | null>(null);
  const [audit, setAudit] = useState<Event[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [recon, setRecon] = useState<any>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [benName, setBenName] = useState("");
  const [accountRef, setAccountRef] = useState("");
  const [disputeTx, setDisputeTx] = useState("");
  const [reason, setReason] = useState("");
  const [intentAmount, setIntentAmount] = useState("");
  const [intentId, setIntentId] = useState("");
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [statement, setStatement] = useState<Tx[]>([]);
  const [risk, setRisk] = useState<any[]>([]);
  const [riskNote, setRiskNote] = useState("");

  const headers = useMemo(() => ({ Authorization: "Bearer " + token }), [token]);
  const get = useCallback((path: string, extra: Record<string, unknown> = {}) => axios.get(API + path, { headers, ...extra }), [headers]);
  const post = useCallback((path: string, data: unknown, extra: Record<string, unknown> = {}) => axios.post(API + path, data, { headers, ...extra }), [headers]);

  const logout = useCallback(() => {
    localStorage.removeItem("fincore_token"); localStorage.removeItem("fincore_user");
    setToken(""); setUser(null); setWallet(null); setTxs([]); setPage("Overview");
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true); setError("");
    try {
      const [d, t, b, ds, h, l, lc, a, n] = await Promise.all([
        get("/dashboard"), get("/transactions"), get("/beneficiaries"), get("/disputes"),
        axios.get(API + "/health"), get("/ledger"), get("/ledger/check"), get("/audit"), get("/notifications")
      ]);
      setWallet(d.data.data.wallet); setTxs(t.data.data || d.data.data.transactions || []);
      setBeneficiaries(b.data.data || []); setDisputes(ds.data.data || []);
      setApiOnline(h.data.status === "healthy"); setLedger(l.data.data || []);
      setLedgerCheck(lc.data.data); setAudit(a.data.data || []); setNotifications(n.data.data || []);
      if (ops(user?.role)) { const r = await get("/operations/reconciliation"); setRecon(r.data.data); }
    } catch (e) { setError(errText(e)); if ((e as AxiosError).response?.status === 401) logout(); }
    finally { setLoading(false); }
  }, [token, get, user?.role, logout]);

  useEffect(() => { axios.get(API + "/health").then(r => setApiOnline(r.data.status === "healthy")).catch(() => setApiOnline(false)); }, []);
  useEffect(() => { if (token && user) void refresh(); }, [token, user, refresh]);

  async function signIn(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await axios.post(API + "/auth/demo-login", { email: email.trim(), password });
      const u = r.data.data.user as User; const t = r.data.data.token as string;
      localStorage.setItem("fincore_token", t); localStorage.setItem("fincore_user", JSON.stringify(u));
      setUser(u); setToken(t); setNotice("Signed in to the synthetic FinCore workspace.");
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  async function action(e: FormEvent, path: string, body: unknown, success: string, done?: () => void) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { await post(path, body); setNotice(success); done?.(); await refresh(); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  async function transfer(e: FormEvent) {
    e.preventDefault(); const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n * 100)) { setError("Enter a valid positive amount with at most two decimal places."); return; }
    setBusy(true); setError("");
    try {
      await post("/transfers", { amountPaise: Math.round(n * 100), description: description.trim() || "Wallet transfer" }, { headers: { ...headers, "Idempotency-Key": crypto.randomUUID() } });
      setAmount(""); setDescription(""); setNotice("Transfer completed in the synthetic environment."); await refresh();
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  async function createIntent(e: FormEvent) {
    e.preventDefault(); const n = Number(intentAmount);
    if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n * 100)) { setError("Enter a valid positive amount with at most two decimal places."); return; }
    setBusy(true); setError("");
    try {
      const r = await post("/payment-intents", { amountPaise: Math.round(n * 100), description: "Wallet top-up" }, { headers: { ...headers, "Idempotency-Key": crypto.randomUUID() } });
      setIntentId(r.data.data.id); setNotice("Sandbox payment intent created. No real payment was initiated.");
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }
  async function confirmIntent() {
    if (!intentId) return; setBusy(true); setError("");
    try { await post("/payment-intents/" + encodeURIComponent(intentId) + "/confirm", {}); setIntentId(""); setIntentAmount(""); setNotice("Sandbox intent confirmed."); await refresh(); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function loadStatement() {
    setBusy(true); setError("");
    try { const r = await get("/statements?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to + "T23:59:59")); setStatement(r.data.data || []); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function exportStatement() {
    setBusy(true); setError("");
    try {
      const r = await get("/statements?from=" + encodeURIComponent(from) + "&to=" + encodeURIComponent(to + "T23:59:59") + "&format=csv", { responseType: "blob" });
      const url = URL.createObjectURL(r.data); const a = document.createElement("a"); a.href = url; a.download = "fincore-statement.csv"; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function analyzeRisk() {
    if (!txs.length) { setError("No transactions are available for analysis."); return; }
    setBusy(true); setError("");
    try {
      const payload = txs.map(t => ({ transaction_id: t.id, customer_id: user?.id || "account", amount: (Number(t.amount_paise) / 100).toFixed(2), timestamp_minutes_ago: Math.max(0, Math.floor((Date.now() - new Date(t.created_at).getTime()) / 60000)), country: "IN" }));
      const r = await axios.post(ANALYTICS + "/risk/analyze", { transactions: payload });
      setRisk(r.data.results || []); setRiskNote(r.data.disclaimer || "");
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  const filtered = useMemo(() => txs.filter(t => [t.description, t.reference, t.status, t.type].join(" ").toLowerCase().includes(query.toLowerCase())), [txs, query]);
  const nav: { name: string; icon: LucideIcon }[] = [
    { name: "Overview", icon: LayoutDashboard }, { name: "Wallet", icon: Wallet },
    { name: "Transfers", icon: ArrowLeftRight }, { name: "Payment intents", icon: Plus },
    { name: "Beneficiaries", icon: Users }, { name: "Transactions", icon: FileText },
    { name: "Statements", icon: Download }, { name: "Disputes", icon: ShieldAlert },
    { name: "Ledger", icon: Landmark }, { name: "Risk & audit", icon: Activity },
    { name: "Notifications", icon: Bell },
    ...(ops(user?.role) ? [{ name: "Operations", icon: Activity }] : [])
  ];

  if (!token || !user) return <div className="login"><form className="login-card" onSubmit={signIn}>
    <div className="brand-mark"><Wallet size={25} /></div><p className="eyebrow">DIGITAL FINANCE PLATFORM</p>
    <h1>Welcome to <span>FinCore</span></h1><p className="muted">Sign in to access your synthetic wallet and payments workspace.</p>
    {error && <div className="error-box">{error}</div>}
    <label>Email address</label><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" placeholder="you@example.com" required />
    <label>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" required />
    <button className="primary full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    <small>Demo environment only · Never enter real banking credentials</small>
    <span className={"connection " + (apiOnline ? "online" : "offline")}><i /> API {apiOnline ? "connected" : apiOnline === false ? "unavailable" : "checking"}</span>
  </form></div>;

  return <div className="shell">
    <aside className="sidebar"><div className="brand"><div className="brand-mark"><Wallet size={20} /></div><div><b>FinCore</b><small>FINANCIAL WORKSPACE</small></div></div>
      <div className="workspace-label">WORKSPACE</div><nav>{nav.map(item => { const Icon = item.icon; return <button key={item.name} className={page === item.name ? "active" : ""} onClick={() => { setPage(item.name); setQuery(""); setError(""); }}><Icon size={17} />{item.name}</button>; })}</nav>
      <div className="side-bottom"><div className="user"><div className="avatar">{user.name.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase()}</div><div><b>{user.name}</b><small>{user.role.replace(/_/g, " ")}</small></div></div><button className="logout" onClick={logout}><LogOut size={16} /> Sign out</button></div>
    </aside>
    <main className="main"><header><div><p className="eyebrow">FINCORE / {page.toUpperCase()}</p><h1>{page}</h1><p className="welcome-line">Welcome, {user.name.split(" ")[0]}</p></div><div className="header-actions"><span className="sim-badge"><i /> SYNTHETIC DATA</span><span className={"api-pill " + (apiOnline ? "online" : "offline")}><i />{apiOnline ? "API online" : "API offline"}</span><button className="icon-btn" onClick={() => void refresh()} disabled={loading} title="Refresh"><RefreshCw size={17} /></button></div></header>
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")}><X size={15} /></button></div>}
      {error && <div className="error-box" role="alert"><CircleAlert size={16} />{error}<button onClick={() => setError("")}><X size={15} /></button></div>}
      {loading && <p className="loading-line">Refreshing account data…</p>}

      {page === "Overview" && <>
        <section className="hero-card"><div><p className="eyebrow light">AVAILABLE BALANCE · {wallet?.currency || "—"}</p><h2>{wallet ? cash(wallet.balance_paise, wallet.currency) : "—"}</h2><p>{wallet?.name || "Wallet"} · Simulated funds only</p></div><div className="hero-icon"><Wallet size={30} /></div></section>
        <div className="stats"><Stat title="Transactions" value={String(txs.length)} hint="Loaded from account API" /><Stat title="Beneficiaries" value={String(beneficiaries.length)} hint="Saved recipients" /><Stat title="Open disputes" value={String(disputes.filter(d => d.status === "OPEN").length)} hint="Current account records" /><Stat title="Ledger integrity" value={ledgerCheck ? ledgerCheck.balanced ? "Balanced" : "Mismatch" : "—"} hint="Backend verification" /></div>
        <div className="grid-two"><section className="panel"><Section title="Recent transactions" action={<button className="text-btn" onClick={() => setPage("Transactions")}>View all →</button>} /><TxTable rows={txs.slice(0, 6)} currency={wallet?.currency || "INR"} /></section><section className="panel"><Section title="Account snapshot" /><Snapshot label="Account holder" value={user.name} /><Snapshot label="Role" value={user.role.replace(/_/g, " ")} /><Snapshot label="Wallet currency" value={wallet?.currency || "—"} /><Snapshot label="API connection" value={apiOnline ? "Connected" : "Unavailable"} /><button className="text-btn" onClick={() => setPage("Statements")}>Open statements →</button></section></div>
      </>}

      {page === "Wallet" && <section className="panel wallet-panel"><p className="eyebrow">PRIMARY WALLET</p><h2>{wallet ? cash(wallet.balance_paise, wallet.currency) : "—"}</h2><p className="muted">Available simulated balance. No real funds are held or transferred.</p><Snapshot label="Wallet ID" value={wallet?.id || "—"} /><Snapshot label="Wallet name" value={wallet?.name || "—"} /><Snapshot label="Currency" value={wallet?.currency || "—"} /><Snapshot label="Account holder" value={user.name} /></section>}

      {page === "Transfers" && <section className="panel form-panel"><Section title="Send a simulated transfer" /><p className="muted">Server validates funds and posts paired ledger entries atomically. A unique idempotency key is generated for each submission.</p><form onSubmit={transfer}><label>Amount ({wallet?.currency || "INR"})</label><input type="number" min="0.01" step="0.01" max={wallet ? String(wallet.balance_paise / 100) : undefined} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" required /><label>Description</label><input value={description} onChange={e => setDescription(e.target.value)} maxLength={120} placeholder="Transfer description" /><button className="primary" disabled={busy || !wallet}>{busy ? "Processing…" : "Confirm transfer"}</button></form></section>}

      {page === "Payment intents" && <div className="grid-two"><section className="panel form-panel"><Section title="Create sandbox payment intent" /><p className="muted">Creates a local sandbox intent. No payment provider is contacted.</p><form onSubmit={createIntent}><label>Amount ({wallet?.currency || "INR"})</label><input type="number" min="0.01" step="0.01" value={intentAmount} onChange={e => setIntentAmount(e.target.value)} placeholder="0.00" required /><button className="primary" disabled={busy}>{busy ? "Creating…" : "Create intent"}</button></form></section><section className="panel"><Section title="Confirm intent" /><p className="muted">Enter the ID returned by the create request.</p><input value={intentId} onChange={e => setIntentId(e.target.value)} placeholder="Payment intent ID" /><button className="primary" disabled={busy || !intentId.trim()} onClick={confirmIntent}>Confirm sandbox intent</button></section></div>}

      {page === "Beneficiaries" && <div className="grid-two"><section className="panel form-panel"><Section title="Add beneficiary" /><form onSubmit={e => action(e, "/beneficiaries", { name: benName, accountRef }, "Beneficiary added.", () => { setBenName(""); setAccountRef(""); })}><label>Name</label><input value={benName} onChange={e => setBenName(e.target.value)} minLength={2} maxLength={80} required placeholder="Beneficiary name" /><label>Account reference (synthetic)</label><input value={accountRef} onChange={e => setAccountRef(e.target.value)} minLength={4} maxLength={40} required placeholder="Synthetic reference" /><button className="primary" disabled={busy}><Plus size={16} /> Add beneficiary</button></form></section><section className="panel"><Section title={"Saved beneficiaries · " + beneficiaries.length} />{beneficiaries.length ? beneficiaries.map(b => <div className="beneficiary" key={b.id}><div className="avatar">{b.name.slice(0, 2).toUpperCase()}</div><div><b>{b.name}</b><small>{b.account_ref}</small></div></div>) : <Empty text="No beneficiaries have been added." />}</section></div>}

      {page === "Transactions" && <section className="panel"><Section title="Transaction history" action={<div className="search-box"><Search size={15} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search transactions…" /></div>} /><TxTable rows={filtered} currency={wallet?.currency || "INR"} /></section>}

      {page === "Statements" && <section className="panel"><Section title="Financial statements" action={<button className="secondary" onClick={exportStatement} disabled={busy}><Download size={15} /> Export CSV</button>} /><div className="filter-row"><label>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label><label>To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label><button className="primary" onClick={loadStatement} disabled={busy}>Load statement</button></div><TxTable rows={statement} currency={wallet?.currency || "INR"} /></section>}

      {page === "Disputes" && <div className="grid-two"><section className="panel form-panel"><Section title="Raise a dispute" /><form onSubmit={e => action(e, "/disputes", { transactionId: disputeTx, reason }, "Dispute submitted.", () => { setDisputeTx(""); setReason(""); })}><label>Transaction</label><select value={disputeTx} onChange={e => setDisputeTx(e.target.value)} required><option value="">Choose a transaction</option>{txs.map(t => <option key={t.id} value={t.id}>{t.reference} · {cash(t.amount_paise, wallet?.currency || "INR")}</option>)}</select><label>Reason</label><textarea value={reason} onChange={e => setReason(e.target.value)} minLength={5} maxLength={500} rows={4} required placeholder="Describe the issue" /><button className="primary" disabled={busy || !txs.length}>Submit dispute</button></form></section><section className="panel"><Section title={"Disputes · " + disputes.length} />{disputes.length ? disputes.map(d => <div className="audit-row" key={d.id}><div><b>{d.reason}</b><small>{d.transaction_id}</small></div><span className="status">{d.status}</span><small>{when(d.created_at)}</small></div>) : <Empty text="No disputes have been raised." />}</section></div>}

      {page === "Ledger" && <section className="panel"><Section title="Double-entry ledger" /><p className="muted">Live entries and balance invariant returned by the ledger service.</p><div className="stats"><Stat title="Entries" value={String(ledger.length)} hint="Persisted postings" /><Stat title="Debits" value={ledgerCheck ? cash(ledgerCheck.d, wallet?.currency || "INR") : "—"} hint="Total debit" /><Stat title="Credits" value={ledgerCheck ? cash(ledgerCheck.c, wallet?.currency || "INR") : "—"} hint="Total credit" /><Stat title="Integrity" value={ledgerCheck ? ledgerCheck.balanced ? "Balanced" : "Mismatch" : "—"} hint="Backend check" /></div><LedgerTable rows={ledger} currency={wallet?.currency || "INR"} /></section>}

      {page === "Risk & audit" && <div className="grid-two"><section className="panel"><Section title="Risk analytics" action={<button className="primary" disabled={busy || !txs.length} onClick={analyzeRisk}>{busy ? "Analyzing…" : "Analyze transactions"}</button>} /><p className="muted">Uses actual account transaction records. Risk flags are decision support, not proof of fraud.</p>{risk.length ? <><div className="stats"><Stat title="Analyzed" value={String(risk.length)} hint="Analytics API results" /><Stat title="Flagged" value={String(risk.filter(x => x.flags?.length).length)} hint="Risk signals" /></div><div className="table-wrap"><table><thead><tr><th>TRANSACTION</th><th>SCORE</th><th>FLAGS</th></tr></thead><tbody>{risk.map(x => <tr key={x.transaction_id}><td>{String(x.transaction_id).slice(0, 14)}</td><td>{x.risk_score}/100</td><td>{x.flags?.length ? x.flags.join(", ") : "No flags"}</td></tr>)}</tbody></table></div><p className="muted">{riskNote}</p></> : <Empty text="Run analysis to view results from the FastAPI service." />}</section><section className="panel"><Section title="Audit trail" />{audit.length ? audit.slice(0, 40).map(a => <div className="audit-row" key={a.id}><div><b>{a.action}</b><small>{a.actor}</small></div><small>{when(a.created_at)}</small></div>) : <Empty text="No audit events available." />}</section></div>}

      {page === "Notifications" && <section className="panel"><Section title="Notification outbox" /><p className="muted">Sandbox notification records. No real messages are sent.</p>{notifications.length ? <div className="table-wrap"><table><thead><tr><th>CHANNEL</th><th>RECIPIENT</th><th>TEMPLATE</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{notifications.map(n => <tr key={n.id}><td>{n.channel}</td><td>{n.recipient}</td><td>{n.template}</td><td><span className="status">{n.status}</span></td><td>{when(n.created_at)}</td></tr>)}</tbody></table></div> : <Empty text="No notification records available." />}</section>}

      {page === "Operations" && ops(user.role) && <><div className="stats"><Stat title="Payment intents" value={String(recon?.intents?.total_intents ?? "—")} hint="Sandbox records" /><Stat title="Succeeded" value={String(recon?.intents?.succeeded ?? "—")} hint="Successful intents" /><Stat title="Failed" value={String(recon?.intents?.failed ?? "—")} hint="Failed intents" /><Stat title="Pending" value={String(recon?.intents?.pending ?? "—")} hint="Awaiting processing" /></div><div className="grid-two"><section className="panel"><Section title="Provider reconciliation" />{recon?.providerEvents?.length ? recon.providerEvents.map((v: any) => <Snapshot key={v.status} label={v.status} value={String(v.count)} />) : <Empty text="No provider events recorded." />}<Snapshot label="Missing capture transaction" value={String(recon?.intents?.missing_capture_transaction ?? "—")} /></section><section className="panel"><Section title="Ledger integrity" /><h2 className={ledgerCheck?.balanced ? "good" : "bad"}>{ledgerCheck ? ledgerCheck.balanced ? "Balanced" : "Mismatch detected" : "Unavailable"}</h2><Snapshot label="Debit total" value={ledgerCheck ? cash(ledgerCheck.d) : "—"} /><Snapshot label="Credit total" value={ledgerCheck ? cash(ledgerCheck.c) : "—"} /></section></div><section className="panel"><Section title="Recent audit events" />{audit.slice(0, 50).map(a => <div className="audit-row" key={a.id}><div><b>{a.action}</b><small>{a.actor}</small></div><small>{when(a.created_at)}</small></div>)}</section></>}
      <footer>FinCore · Synthetic data only · No real funds or live banking services</footer>
    </main>
  </div>;
}

function Stat({ title, value, hint }: { title: string; value: string; hint: string }) { return <div className="stat"><small>{title}</small><b>{value}</b><span>{hint}</span></div>; }
function Section({ title, action }: { title: string; action?: ReactNode }) { return <div className="section-head"><h3>{title}</h3>{action}</div>; }
function Snapshot({ label, value }: { label: string; value: string }) { return <div className="snapshot-row"><span>{label}</span><b>{value}</b></div>; }
function Empty({ text }: { text: string }) { return <div className="empty-state">{text}</div>; }
function TxTable({ rows, currency }: { rows: Tx[]; currency: string }) {
  return <div className="table-wrap"><table><thead><tr><th>TRANSACTION</th><th>REFERENCE</th><th>DATE</th><th>STATUS</th><th className="right">AMOUNT</th></tr></thead><tbody>
    {rows.map(t => <tr key={t.id}><td><b>{t.description}</b><small>{t.type}</small></td><td>{t.reference}</td><td>{when(t.created_at)}</td><td><span className={"status " + t.status.toLowerCase()}>{t.status}</span></td><td className="right amount">{cash(t.amount_paise, currency)}</td></tr>)}
    {!rows.length && <tr><td colSpan={5} className="empty">No transactions found.</td></tr>}
  </tbody></table></div>;
}
function LedgerTable({ rows, currency }: { rows: Entry[]; currency: string }) {
  return <div className="table-wrap"><table><thead><tr><th>ACCOUNT</th><th>ENTRY</th><th>TRANSACTION</th><th>DATE</th><th className="right">AMOUNT</th></tr></thead><tbody>
    {rows.map(r => <tr key={r.id}><td>{r.account}</td><td>{r.entry_type}</td><td>{r.transaction_id.slice(0, 14)}</td><td>{when(r.created_at)}</td><td className="right">{cash(r.amount_paise, currency)}</td></tr>)}
    {!rows.length && <tr><td colSpan={5} className="empty">No ledger entries found.</td></tr>}
  </tbody></table></div>;
}
