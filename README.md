# TradeX — Real-Time Paper Trading Platform

TradeX is a full-stack paper trading platform for simulated Indian NSE equities using **virtual money only**. No real exchange, broker, or payment integration is included.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the service design, correctness guarantees, and Redis Pub/Sub protocol, and [AGENTS.md](AGENTS.md) for engineering rules.

## Tech Stack

- **Frontend**: React 19, Redux Toolkit, React Router, Tailwind CSS v4, TradingView Lightweight Charts v5, Vite
- **Backend**: Node.js (ESM), Express 5, `ws` WebSockets
- **Data**: PostgreSQL 16 (`pg` + SQL migrations), Redis 7 Pub/Sub
- **Auth**: `bcrypt`, JWT in `httpOnly`, `SameSite=Lax` cookies
- **Infra**: Docker, Docker Compose, Nginx (`least_conn` WS load balancing)
- **Testing**: Vitest, Supertest, k6

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Edit .env to set a strong JWT_SECRET and CLIENT_URL=http://localhost:8080
docker compose up -d --build
```

Open `http://localhost:8080` in your browser.
- Every new account starts with **₹1,00,000.00** (`10_000_000` paise) created atomically with its `INITIAL_CREDIT` ledger entry and default watchlist.
- Database migrations and 50 NSE equities (with seeded `1m`, `5m`, and `1d` candles) run automatically via `db-init`.

## Local Development (Without Docker)

Ensure PostgreSQL 16 and Redis 7 are running and `.env` is configured:

```bash
npm install
npm run migrate
npm run seed

# Start services in separate terminals
npm run dev:api
npm run dev:gateway
npm run dev:simulator
npm run dev:engine
npm run dev:client
```

## Running Tests & Load Tests

```bash
# Unit, API, WS gateway, simulator, and concurrency tests
npm test

# Real PostgreSQL integration test (requires running Postgres)
TEST_DATABASE_URL=postgresql://tradex:tradex_dev_password@localhost:5432/tradex npm test

# Build frontend production bundle
npm run build:client

# k6 WebSocket load test (3,000 clients × 10 symbols, p95 < 50 ms target)
k6 run loadtest/ws_loadtest.js
```

Real measured benchmark results belong in [loadtest/RESULTS.md](loadtest/RESULTS.md).

## Repository Layout

```
client/            React + Vite app (landing, auth, watchlists, charts, orders, portfolio)
server/api/        Express REST API
server/gateway/    Stateless ws gateway (horizontally scalable)
server/simulator/  1s tick generator & 1m/5m/1d candle aggregator
server/engine/     Atomic order matching engine
server/shared/     BigInt paise math, db, redis, config, validation, auth, logger
db/                SQL migrations and 50-stock seed scripts
nginx/             Reverse proxy configs for client and WS replicas
loadtest/          k6 load test script and RESULTS.md
docs/images/       Architecture SVG diagram
```
