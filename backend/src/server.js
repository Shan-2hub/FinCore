import "dotenv/config";
import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import db from "./db.js";

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:5173" }));
app.use(express.json({ limit: "100kb" }));
const uid = () => crypto.randomUUID();
const SECRET = process.env.JWT_SECRET || "local-demo-secret-change-me";

function audit(actor, action, details) {
  db.prepare("INSERT INTO audit_logs(id,actor,action,details) VALUES(?,?,?,?)")
    .run(uid(), actor, action, JSON.stringify(details));
}
function fail(res, status, message) {
  return res.status(status).json({ success:false, error:{ message } });
}
function auth(req,res,next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i,"");
  if (!token) return fail(res,401,"Authentication required");
  try { req.user = jwt.verify(token, SECRET); next(); }
  catch { return fail(res,401,"Invalid or expired session"); }
}
function role(...roles) {
  return (req,res,next) => roles.includes(req.user.role) ? next() : fail(res,403,"Insufficient role");
}
const demoLogin = z.object({ email:z.string().email(), password:z.string().min(1) });

app.get("/api/health", (_req,res)=>res.json({success:true,service:"FinCore API",status:"healthy",mode:"synthetic-demo"}));

app.post("/api/auth/demo-login",(req,res)=>{
  const parsed = demoLogin.safeParse(req.body);
  if (!parsed.success) return fail(res,400,"Valid email and password are required");
  if (parsed.data.email !== "demo@fincore.local" || parsed.data.password !== "demo123") return fail(res,401,"Use demo@fincore.local / demo123");
  const user = db.prepare("SELECT id,name,email,role FROM users WHERE email=?").get(parsed.data.email);
  const token = jwt.sign({sub:user.id,name:user.name,email:user.email,role:user.role},SECRET,{expiresIn:"4h"});
  res.json({success:true,data:{token,user}});
});

app.get("/api/dashboard",auth,(req,res)=>{
  const wallet = db.prepare("SELECT id,name,currency,balance_paise FROM wallets WHERE user_id=?").get(req.user.sub);
  const transactions = db.prepare("SELECT * FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 8").all(req.user.sub);
  const total = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE user_id=?").get(req.user.sub).n;
  res.json({success:true,data:{wallet,transactions,totalTransactions:total,simulated:true}});
});
app.get("/api/wallet",auth,(req,res)=>{
  const wallet = db.prepare("SELECT id,name,currency,balance_paise FROM wallets WHERE user_id=?").get(req.user.sub);
  res.json({success:true,data:wallet});
});
app.get("/api/transactions",auth,(req,res)=>{
  const rows=db.prepare("SELECT * FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(req.user.sub);
  res.json({success:true,data:rows});
});
app.get("/api/beneficiaries",auth,(req,res)=>{
  res.json({success:true,data:db.prepare("SELECT * FROM beneficiaries WHERE user_id=? ORDER BY created_at DESC").all(req.user.sub)});
});
app.post("/api/beneficiaries",auth,(req,res)=>{
  const schema=z.object({name:z.string().trim().min(2).max(80),accountRef:z.string().trim().min(4).max(40)});
  const p=schema.safeParse(req.body); if(!p.success)return fail(res,400,"Name and account reference are invalid");
  const id=uid(); db.prepare("INSERT INTO beneficiaries(id,user_id,name,account_ref) VALUES(?,?,?,?)").run(id,req.user.sub,p.data.name,p.data.accountRef);
  audit(req.user.sub,"BENEFICIARY_CREATED",{id,name:p.data.name});
  res.status(201).json({success:true,data:{id,...p.data}});
});

const transferSchema=z.object({amountPaise:z.number().int().positive().max(100000000),description:z.string().trim().min(2).max(120).default("Wallet transfer")});
app.post("/api/transfers",auth,(req,res)=>{
  const p=transferSchema.safeParse(req.body); if(!p.success)return fail(res,400,"Amount must be a positive integer in paise and description must be valid");
  const key=String(req.headers["idempotency-key"]||"");
  if(key.length<8||key.length>100)return fail(res,400,"Provide an Idempotency-Key header (8–100 characters)");
  const old=db.prepare("SELECT transaction_id FROM idempotency_keys WHERE key=?").get(key);
  if(old){const tx=db.prepare("SELECT * FROM transactions WHERE id=?").get(old.transaction_id);return res.json({success:true,duplicate:true,data:tx});}
  const wallet=db.prepare("SELECT * FROM wallets WHERE user_id=?").get(req.user.sub);
  if(!wallet)return fail(res,404,"Wallet not found");
  if(wallet.balance_paise<p.data.amountPaise)return fail(res,409,"Insufficient wallet balance");
  const txid=uid(), ref="FC-"+crypto.randomBytes(6).toString("hex").toUpperCase();
  try {
    db.transaction(()=>{
      const changed=db.prepare("UPDATE wallets SET balance_paise=balance_paise-? WHERE id=? AND balance_paise>=?")
        .run(p.data.amountPaise,wallet.id,p.data.amountPaise);
      if(changed.changes!==1)throw new Error("INSUFFICIENT");
      db.prepare("INSERT INTO transactions(id,user_id,type,description,amount_paise,status,reference) VALUES(?,?,?,?,?,?,?)")
        .run(txid,req.user.sub,"TRANSFER",p.data.description,p.data.amountPaise,"COMPLETED",ref);
      db.prepare("INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise) VALUES(?,?,?,?,?)")
        .run(uid(),txid,"CUSTOMER_WALLET","DEBIT",p.data.amountPaise);
      db.prepare("INSERT INTO ledger_entries(id,transaction_id,account,entry_type,amount_paise) VALUES(?,?,?,?,?)")
        .run(uid(),txid,"TRANSFER_CLEARING","CREDIT",p.data.amountPaise);
      db.prepare("INSERT INTO idempotency_keys(key,transaction_id) VALUES(?,?)").run(key,txid);
      audit(req.user.sub,"TRANSFER_COMPLETED",{txid,amountPaise:p.data.amountPaise,reference:ref});
    })();
  } catch(e) { return fail(res,e.message==="INSUFFICIENT"?409:409,"Transfer was not completed; retry with a new request only after checking status"); }
  res.status(201).json({success:true,data:db.prepare("SELECT * FROM transactions WHERE id=?").get(txid)});
});
app.get("/api/ledger",auth,(req,res)=>{
  res.json({success:true,data:db.prepare(`SELECT le.* FROM ledger_entries le JOIN transactions t ON t.id=le.transaction_id WHERE t.user_id=? ORDER BY le.created_at DESC`).all(req.user.sub)});
});
app.get("/api/ledger/check",auth,(_req,res)=>{
  const row=db.prepare("SELECT COALESCE(SUM(CASE WHEN entry_type='DEBIT' THEN amount_paise ELSE 0 END),0) d, COALESCE(SUM(CASE WHEN entry_type='CREDIT' THEN amount_paise ELSE 0 END),0) c FROM ledger_entries").get();
  res.json({success:true,data:{...row,balanced:row.d===row.c}});
});
app.get("/api/disputes",auth,(req,res)=>{
  res.json({success:true,data:db.prepare(`SELECT d.* FROM disputes d JOIN transactions t ON t.id=d.transaction_id WHERE t.user_id=? ORDER BY d.created_at DESC`).all(req.user.sub)});
});
app.post("/api/disputes",auth,(req,res)=>{
  const p=z.object({transactionId:z.string().min(1),reason:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!p.success)return fail(res,400,"Transaction ID and a reason of at least 5 characters are required");
  const tx=db.prepare("SELECT id FROM transactions WHERE id=? AND user_id=?").get(p.data.transactionId,req.user.sub);
  if(!tx)return fail(res,404,"Transaction not found");
  const id=uid();db.prepare("INSERT INTO disputes(id,transaction_id,reason) VALUES(?,?,?)").run(id,tx.id,p.data.reason);
  audit(req.user.sub,"DISPUTE_OPENED",{id,transactionId:tx.id});
  res.status(201).json({success:true,data:{id,...p.data,status:"OPEN"}});
});
app.get("/api/audit",auth,role("OPERATIONS","ADMIN","CUSTOMER"),(req,res)=>{
  res.json({success:true,data:db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200").all()});
});

// Provider-event simulator: records unique provider event IDs; not a real signed webhook.
app.post("/api/provider/events",auth,role("OPERATIONS","ADMIN"),(req,res)=>{
  const p=z.object({providerEventId:z.string().min(4),eventType:z.string().min(3),payload:z.record(z.any()).default({})}).safeParse(req.body);
  if(!p.success)return fail(res,400,"Invalid provider event");
  const existing=db.prepare("SELECT id FROM payment_events WHERE provider_event_id=?").get(p.data.providerEventId);
  if(existing)return res.json({success:true,duplicate:true,data:existing});
  const id=uid();db.prepare("INSERT INTO payment_events(id,provider_event_id,event_type,status,payload) VALUES(?,?,?,?,?)")
    .run(id,p.data.providerEventId,p.data.eventType,"RECEIVED",JSON.stringify(p.data.payload));
  audit(req.user.sub,"PROVIDER_EVENT_RECEIVED",{id,eventType:p.data.eventType});
  res.status(201).json({success:true,data:{id,status:"RECEIVED",simulated:true}});
});

app.use((err,_req,res,_next)=>{ console.error("Request failed:",err.message);res.status(500).json({success:false,error:{message:"Internal server error"}});});
const port=Number(process.env.PORT||5000);
app.listen(port,()=>console.log(`FinCore API listening at http://localhost:${port}`));
