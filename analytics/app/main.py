import os
from decimal import Decimal, ROUND_HALF_UP
from collections import defaultdict
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List

app = FastAPI(title="FinCore Analytics Service", version="1.0.0",
              description="Synthetic financial calculations and risk decision support. Not proof of fraud.")

allowed_origins = [
    origin.strip()
    for origin in os.getenv("FRONTEND_URL", "http://localhost:5173,http://localhost:5174").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"]
)

class FeeRequest(BaseModel):
    amount: Decimal = Field(gt=0, le=Decimal("10000000"))
    rate_percent: Decimal = Field(ge=0, le=Decimal("100"))

class Transaction(BaseModel):
    transaction_id: str
    customer_id: str
    amount: Decimal = Field(gt=0)
    timestamp_minutes_ago: int = Field(ge=0)
    country: str = "IN"

class RiskRequest(BaseModel):
    transactions: List[Transaction] = Field(min_length=1, max_length=500)

@app.get("/health")
def health():
    return {"status":"healthy","service":"fincore-analytics","synthetic_data_only":True}

@app.post("/fees/calculate")
def calculate_fee(payload: FeeRequest):
    fee = (payload.amount * payload.rate_percent / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {"amount":str(payload.amount), "fee":str(fee), "total":str(payload.amount+fee), "rounding":"ROUND_HALF_UP"}

@app.post("/risk/analyze")
def analyze_risk(payload: RiskRequest):
    by_customer = defaultdict(list)
    for tx in payload.transactions:
        by_customer[tx.customer_id].append(tx)
    results=[]
    for tx in payload.transactions:
        reasons=[]
        recent = [x for x in by_customer[tx.customer_id] if x.timestamp_minutes_ago <= 10]
        if len(recent) >= 4: reasons.append("HIGH_VELOCITY")
        if tx.amount >= Decimal("50000"): reasons.append("LARGE_AMOUNT")
        if tx.country != "IN": reasons.append("UNEXPECTED_COUNTRY")
        score=min(100, len(reasons)*30)
        results.append({"transaction_id":tx.transaction_id,"risk_score":score,
                        "flags":reasons,"decision_support_only":True})
    return {"results":results,"disclaimer":"Risk flags are decision support, not proof of fraud."}

