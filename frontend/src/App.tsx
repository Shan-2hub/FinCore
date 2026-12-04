import {useEffect,useState} from 'react';
import axios from 'axios';
import {Wallet,LayoutDashboard,ArrowLeftRight,Users,ReceiptText,ShieldAlert,Activity,Plus,RefreshCw,LogOut,Landmark} from 'lucide-react';

const API='http://localhost:5000/api';
type Tx={id:string;type:string;description:string;amount_paise:number;status:string;reference:string;created_at:string};
type Beneficiary={id:string;name:string;account_ref:string};
export default function App(){
 const [token,setToken]=useState(localStorage.getItem('fincore_token')||'');
 const [page,setPage]=useState('Overview');
 const [wallet,setWallet]=useState<any>(null);
 const [txs,setTxs]=useState<Tx[]>([]);
 const [beneficiaries,setBeneficiaries]=useState<Beneficiary[]>([]);
 const [notice,setNotice]=useState('');
 const [amount,setAmount]=useState('250');
 const [description,setDescription]=useState('Demo transfer');
 const [beneficiaryName,setBeneficiaryName]=useState('');
 const [accountRef,setAccountRef]=useState('');
 const [disputeTx,setDisputeTx]=useState('');
 const [reason,setReason]=useState('');
 const [busy,setBusy]=useState(false);
 const headers={headers:{Authorization:`Bearer ${token}`}};
 async function login(){
  try{const r=await axios.post(`${API}/auth/demo-login`,{email:'demo@fincore.local',password:'demo123'});setToken(r.data.data.token);localStorage.setItem('fincore_token',r.data.data.token);setNotice('Demo session started');}
  catch{setNotice('Cannot connect to API. Start the backend first.');}
 }
 async function load(){
  if(!token)return;
  try{const [d,t,b]=await Promise.all([axios.get(`${API}/dashboard`,headers),axios.get(`${API}/transactions`,headers),axios.get(`${API}/beneficiaries`,headers)]);setWallet(d.data.data.wallet);setTxs(t.data.data);setBeneficiaries(b.data.data);}
  catch{setNotice('Session expired or API unavailable. Sign in again.');}
 }
 useEffect(()=>{if(token)load();},[token]);
 async function addBeneficiary(e:React.FormEvent){e.preventDefault();setBusy(true);try{await axios.post(`${API}/beneficiaries`,{name:beneficiaryName,accountRef},headers);setBeneficiaryName('');setAccountRef('');setNotice('Beneficiary added');await load();}catch(e:any){setNotice(e.response?.data?.error?.message||'Could not add beneficiary');}finally{setBusy(false);}}
 async function transfer(e:React.FormEvent){e.preventDefault();setBusy(true);try{await axios.post(`${API}/transfers`,{amountPaise:Math.round(Number(amount)*100),description},{...headers,headers:{...headers.headers,'Idempotency-Key':crypto.randomUUID()}});setNotice('Simulated transfer completed');await load();}catch(e:any){setNotice(e.response?.data?.error?.message||'Transfer failed');}finally{setBusy(false);}}
 async function createDispute(e:React.FormEvent){e.preventDefault();try{await axios.post(`${API}/disputes`,{transactionId:disputeTx,reason},headers);setNotice('Dispute created');setReason('');}catch(e:any){setNotice(e.response?.data?.error?.message||'Could not create dispute');}}
 const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format((paise||0)/100);
 const nav=[['Overview',LayoutDashboard],['Wallet',Wallet],['Transfers',ArrowLeftRight],['Beneficiaries',Users],['Transactions',ReceiptText],['Disputes',ShieldAlert],['Ledger',Landmark],['Risk & Audit',Activity]] as const;
 if(!token)return <div className="login"><div className="login-card"><div className="brand-mark"><Wallet/></div><p className="eyebrow">DIGITAL FINANCE PLATFORM</p><h1>Welcome to <span>FinCore</span></h1><p className="muted">A simulated wallet, ledger and payments workspace.</p><button className="primary full" onClick={login}>Enter demo workspace</button><small>Demo access Â· demo@fincore.local Â· demo123</small></div></div>;
 return <div className="shell"><aside className="sidebar"><div className="brand"><div className="brand-mark"><Wallet size={20}/></div><div><b>FinCore</b><small>FINANCIAL OS</small></div></div><div className="workspace-label">WORKSPACE</div><nav>{nav.map(([n,Icon])=><button key={n} className={page===n?'active':''} onClick={()=>setPage(n)}><Icon size={17}/>{n}</button>)}</nav><div className="side-bottom"><div className="user"><div className="avatar">DC</div><div><b>Demo Customer</b><small>Customer account</small></div></div><button className="logout" onClick={()=>{localStorage.removeItem('fincore_token');setToken('');}}><LogOut size={16}/> Sign out</button></div></aside>
 <main className="main"><header><div><p className="eyebrow">CUSTOMER WORKSPACE / {page.toUpperCase()}</p><h1>{page}</h1></div><div className="header-actions"><span className="sim-badge"><i/> SIMULATED ENVIRONMENT</span><button className="icon-btn" onClick={load}><RefreshCw size={17}/></button></div></header>
 {notice&&<div className="notice" onClick={()=>setNotice('')}>{notice} <b>Ã—</b></div>}
 {page==='Overview'&&<><div className="hero-card"><div><p className="eyebrow light">TOTAL AVAILABLE BALANCE</p><h2>{money(wallet?.balance_paise||0)}</h2><p>Primary wallet Â· INR Â· Synthetic demo funds</p></div><div className="hero-icon"><Wallet size={30}/></div></div><div className="stats"><Stat title="Transactions" value={String(txs.length)} hint="Recorded activity"/><Stat title="Beneficiaries" value={String(beneficiaries.length)} hint="Saved recipients"/><Stat title="Wallet status" value="Active" hint="Demo account"/></div><Section title="Recent transactions" action={<button className="text-btn" onClick={()=>setPage('Transactions')}>View all</button>}/><TransactionTable txs={txs.slice(0,5)} money={money}/></>}
 {page==='Wallet'&&<><div className="panel wallet-panel"><p className="eyebrow">PRIMARY WALLET</p><h2>{money(wallet?.balance_paise||0)}</h2><p className="muted">Available simulated balance</p><div className="wallet-meta"><span>Wallet ID</span><b>{wallet?.id||'â€”'}</b><span>Currency</span><b>INR</b><span>Account type</span><b>Demo customer</b></div></div></>}
 {page==='Transfers'&&<div className="panel form-panel"><Section title="Send a transfer"/><p className="muted">Transfers use synthetic funds and a double-entry ledger. Amount is entered in INR.</p><form onSubmit={transfer}><label>Amount (INR)</label><input type="number" min="1" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} required/><label>Description</label><input value={description} onChange={e=>setDescription(e.target.value)} required/><button className="primary" disabled={busy}>{busy?'Processingâ€¦':'Confirm simulated transfer'}</button></form></div>}
 {page==='Beneficiaries'&&<><div className="panel form-panel"><Section title="Add beneficiary"/><form onSubmit={addBeneficiary}><label>Beneficiary name</label><input value={beneficiaryName} onChange={e=>setBeneficiaryName(e.target.value)} required/><label>Account reference (synthetic)</label><input value={accountRef} onChange={e=>setAccountRef(e.target.value)} required/><button className="primary" disabled={busy}><Plus size={16}/> Add beneficiary</button></form></div><div className="panel"><Section title="Saved beneficiaries"/>{beneficiaries.map(b=><div className="beneficiary" key={b.id}><div className="avatar">{b.name.slice(0,2).toUpperCase()}</div><div><b>{b.name}</b><small>{b.account_ref}</small></div></div>)}</div></>}
 {page==='Transactions'&&<div className="panel"><Section title="Transaction history"/><TransactionTable txs={txs} money={money}/></div>}
 {page==='Disputes'&&<div className="panel form-panel"><Section title="Raise a dispute"/><form onSubmit={createDispute}><label>Transaction ID</label><select value={disputeTx} onChange={e=>setDisputeTx(e.target.value)} required><option value="">Select transaction</option>{txs.map(t=><option key={t.id} value={t.id}>{t.reference} Â· {money(t.amount_paise)}</option>)}</select><label>Reason</label><textarea value={reason} onChange={e=>setReason(e.target.value)} required minLength={5}/><button className="primary">Submit dispute</button></form></div>}
 {page==='Ledger'&&<Ledger headers={headers}/>}
 {page==='Risk & Audit'&&<RiskAudit headers={headers} txs={txs}/>}
 <footer>FinCore MVP Â· Synthetic data only Â· Not a real banking or payment service</footer></main></div>
}
function Stat({title,value,hint}:{title:string;value:string;hint:string}){return <div className="stat"><small>{title}</small><b>{value}</b><span>{hint}</span></div>}
function Section({title,action}:{title:string;action?:React.ReactNode}){return <div className="section-head"><h3>{title}</h3>{action}</div>}
function TransactionTable({txs,money}:{txs:Tx[];money:(n:number)=>string}){return <div className="table-wrap"><table><thead><tr><th>TRANSACTION</th><th>REFERENCE</th><th>DATE</th><th>STATUS</th><th className="right">AMOUNT</th></tr></thead><tbody>{txs.map(t=><tr key={t.id}><td><b>{t.description}</b><small>{t.type}</small></td><td>{t.reference}</td><td>{new Date(t.created_at).toLocaleDateString('en-IN')}</td><td><span className="status">{t.status}</span></td><td className="right amount">âˆ’ {money(t.amount_paise)}</td></tr>)}{!txs.length&&<tr><td colSpan={5} className="empty">No transactions yet. Create a simulated transfer to get started.</td></tr>}</tbody></table></div>}
function Ledger({headers}:{headers:any}){const [rows,setRows]=useState<any[]>([]);const [check,setCheck]=useState<any>(null);useEffect(()=>{Promise.all([axios.get(`${API}/ledger`,headers),axios.get(`${API}/ledger/check`,headers)]).then(([a,b])=>{setRows(a.data.data);setCheck(b.data.data);}).catch(()=>{});},[]);return <div className="panel"><Section title="Double-entry ledger"/><p className="muted">Each transfer creates a debit and corresponding credit. Amounts are stored in paise.</p><div className="stats"><Stat title="Ledger entries" value={String(rows.length)} hint="Recorded postings"/><Stat title="Invariant" value={check?.balanced?'Balanced':'Check'} hint="Total debit equals total credit"/></div><div className="table-wrap"><table><thead><tr><th>ACCOUNT</th><th>ENTRY</th><th>TRANSACTION</th><th className="right">AMOUNT</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.account}</td><td>{r.entry_type}</td><td>{r.transaction_id.slice(0,12)}</td><td className="right">{(r.amount_paise/100).toFixed(2)} INR</td></tr>)}</tbody></table></div></div>}
function RiskAudit({headers,txs}:{headers:any;txs:Tx[]}){
 const [rows,setRows]=useState<any[]>([]);
 const [riskRows,setRiskRows]=useState<any[]>([]);
 const [disclaimer,setDisclaimer]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{axios.get(`${API}/audit`,headers).then(r=>setRows(r.data.data)).catch(()=>setError('Could not load audit events.'));},[]);
 async function analyze(){
  if(!txs.length){setError('No recorded transactions are available. Create a synthetic transfer first.');return;}
  setBusy(true);setError('');
  try{
   const transactions=txs.slice(0,100).map(t=>({
    transaction_id:t.id,
    customer_id:(t as any).user_id||'demo-customer',
    amount:(Number(t.amount_paise)/100).toFixed(2),
    timestamp_minutes_ago:Math.max(0,Math.floor((Date.now()-new Date(t.created_at).getTime())/60000)),
    country:'IN'
   }));
   const result=await axios.post('http://localhost:8001/risk/analyze',{transactions});
   setRiskRows(result.data.results||[]);
   setDisclaimer(result.data.disclaimer||'');
  }catch(e:any){setError(e.response?.data?.detail||'Risk analytics service is unavailable.');}
  finally{setBusy(false);}
 }
 return <><div className="panel"><Section title="Risk analytics" action={<button className="primary" disabled={busy||!txs.length} onClick={analyze}>{busy?'Analyzing…':'Analyze live transactions'}</button>}/><p className="muted">Analysis uses transaction records loaded from the Express API and the FastAPI risk service. Risk flags are decision support, not proof of fraud.</p>{error&&<div className="notice">{error}</div>}{riskRows.length>0&&<><div className="stats"><Stat title="Transactions analyzed" value={String(riskRows.length)} hint="Live API records"/><Stat title="Flagged transactions" value={String(riskRows.filter(r=>r.flags?.length).length)} hint="At least one risk signal"/><Stat title="Highest risk score" value={String(Math.max(...riskRows.map(r=>r.risk_score||0)))} hint="Out of 100"/></div><div className="table-wrap"><table><thead><tr><th>TRANSACTION</th><th>RISK SCORE</th><th>FLAGS</th></tr></thead><tbody>{riskRows.map(r=><tr key={r.transaction_id}><td>{r.transaction_id.slice(0,14)}</td><td>{r.risk_score}</td><td>{r.flags?.length?r.flags.join(', '):'No flags'}</td></tr>)}</tbody></table></div><p className="muted">{disclaimer}</p></>}</div><div className="panel"><Section title="Audit activity"/>{rows.map(r=><div className="audit-row" key={r.id}><b>{r.action}</b><span>{r.actor}</span><small>{new Date(r.created_at).toLocaleString()}</small></div>)}{!rows.length&&<p className="muted">No audit events recorded yet.</p>}</div></>;
}
