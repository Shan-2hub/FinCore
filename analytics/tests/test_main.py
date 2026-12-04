from fastapi.testclient import TestClient
from app.main import app

client=TestClient(app)

def test_health():
    assert client.get("/health").status_code == 200

def test_decimal_fee_rounding():
    r=client.post("/fees/calculate",json={"amount":"100.00","rate_percent":"2.5"})
    assert r.status_code==200
    assert r.json()["fee"]=="2.50"

def test_reject_negative_amount():
    assert client.post("/fees/calculate",json={"amount":"-1","rate_percent":"2"}).status_code==422

def test_risk_flags_high_velocity():
    tx=[{"transaction_id":f"t{i}","customer_id":"c1","amount":"10","timestamp_minutes_ago":i} for i in range(4)]
    r=client.post("/risk/analyze",json={"transactions":tx})
    assert r.status_code==200
    assert "HIGH_VELOCITY" in r.json()["results"][0]["flags"]
