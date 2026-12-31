# TradeX Load Test Results

> **Status: NOT YET EXECUTED**
>
> Neither `docker`, `docker compose`, PostgreSQL, Redis, nor `k6` is installed in the build environment where TradeX was authored. Per engineering discipline, **no numbers are estimated or fabricated**.

## Targets
- **Concurrency**: 3,000 concurrent WebSocket clients, each subscribed to 10 NSE symbols (`RELIANCE`, `TCS`, `HDFCBANK`, `INFY`, `ICICIBANK`, `HINDUNILVR`, `ITC`, `SBIN`, `BHARTIARTL`, `KOTAKBANK`).
- **Latency**: `p95` tick delivery `< 50 ms`, measured end-to-end from simulator `publishedAt` timestamp to client receipt.

## How to Run (on a host with Docker Desktop and k6)

```bash
cp .env.example .env
# Set a strong JWT_SECRET and CLIENT_URL=http://localhost:8080 in .env
docker compose up -d --build
k6 run --summary-export=loadtest/last-summary.json loadtest/ws_loadtest.js
```

## Recorded Run (Fill After Executing)

| Field | Value |
|---|---|
| Date | _pending_ |
| Machine specs (CPU / RAM / OS) | _pending_ |
| Gateway replicas | 2 (default in `docker-compose.yml`) |
| Engine replicas | 2 (default in `docker-compose.yml`) |
| Test duration | _pending_ |
| Peak concurrent WS clients | _pending_ |
| Total ticks received | _pending_ |
| p50 latency (ms) | _pending_ |
| p95 latency (ms) | _pending_ |
| p99 latency (ms) | _pending_ |
| WS error count | _pending_ |
| Target met (`p95 < 50 ms`)? | _pending_ |
| Observed bottleneck & next tuning step | _pending_ |
