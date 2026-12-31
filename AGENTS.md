# TradeX — Agent Guidelines

TradeX is a real-time **paper trading platform** using **simulated market data and virtual money only**. There is no real exchange, broker, or payment integration.

## Tech Stack (Do Not Substitute)

- **Frontend (`client/`)**: React, Redux Toolkit, React Router, Tailwind CSS, TradingView Lightweight Charts
- **Backend (`server/`)**: Node.js (current LTS), Express, `ws` for WebSockets (no Socket.IO)
- **Data**: PostgreSQL with `pg` and SQL migrations (no Prisma/SQLite), Redis Pub/Sub
- **Auth**: `bcrypt`, JWT in an `httpOnly`, `SameSite` cookie
- **Infra**: Docker, Docker Compose, Nginx
- **Language**: JavaScript (ES modules, `"type": "module"`), npm workspaces
- **Testing**: Vitest, Supertest, k6

## Repository Structure

```
client/            React + Vite app
server/api/        REST API service
server/gateway/    WebSocket gateway service (stateless, horizontally scalable)
server/simulator/  Market price tick and candle generator
server/engine/     Order matching engine
server/shared/     db, redis, config, validation, logger, auth utilities
db/                SQL migrations and seed scripts
loadtest/          k6 scripts and real benchmark results (RESULTS.md)
docs/images/       Architecture and sequence diagrams
```

## Core Features

1. Register, login, logout. Every new user gets a wallet of **₹1,00,000** (`10_000_000` paise), created in the **same DB transaction** as the user.
2. Stock search over ~50 seeded Indian stock symbols (NSE equities).
3. Watchlists: create, rename, delete, add and remove stocks.
4. Live prices and candlestick charts (`1m`, `5m`, `1d`) with seeded history.
5. Market and limit orders: place, modify, cancel. Modify and cancel are allowed **only while `OPEN`**.
6. Holdings, today's positions, available and blocked funds, realised and unrealised P&L, order history.
7. Instant order status notifications over WebSocket.

## Business Rules

- **Integer money only**: Store all monetary values as **`BIGINT` paise** (₹1 = 100 paise). Never use floating point (`FLOAT`, `DOUBLE`, `REAL`, or JS float arithmetic) for money. Use `BigInt` (or safe integer paise math with explicit validation) for all monetary calculations.
- **Delivery trading only**: No short selling, no margin, no partial fills.
- **Order lifecycle**: `OPEN` → `EXECUTED`, `CANCELLED`, or `REJECTED`. Terminal states (`EXECUTED`, `CANCELLED`, `REJECTED`) **never** transition to any other state.
- **Limit fill conditions**:
  - `BUY LIMIT`: fills when `market_price <= limit_price`.
  - `SELL LIMIT`: fills when `market_price >= limit_price`.
  - Always fill at the **simulated market price** (not the limit price).
- **Funds blocking & settlement**:
  - `BUY LIMIT` blocks `quantity × limit_price`.
  - `BUY MARKET` blocks `quantity × last_price` **plus a 2% buffer** (using ceiling integer arithmetic: `base + ceil(base * 2 / 100)`).
  - On fill, deduct actual fill cost (`quantity × fill_price`) from blocked funds and **release any unused blocked amount** back to available funds.
  - If actual fill cost exceeds `blocked_for_order + available_balance`, **reject** the order and release its blocked funds.
- **Share blocking**: `SELL` orders block the quantity held in `holdings.blocked_quantity`. Available to sell = `quantity - blocked_quantity`.
- **Double-entry ledger**: **Every** wallet balance or blocked-funds change writes an immutable row in `ledger_entries`.

## Correctness & Reliability Requirements

- **Optimistic concurrency control**: `wallets`, `holdings`, and `orders` each have a `version` column (`INTEGER NOT NULL DEFAULT 1`). Updates check `WHERE version = $expected` and increment `version = version + 1`, retrying a bounded number of times on version conflict.
- **Atomic execution**: Order fill settlement — order status update, wallet adjustment, holding update, position update, and ledger entry insertion — happens inside **one PostgreSQL transaction**.
- **Exactly-once execution**: An order can never execute twice, even with multiple matching engine instances running concurrently. Use atomic conditional updates / `SELECT ... FOR UPDATE SKIP LOCKED` / version checks and unique constraints on ledger execution entries.
- **Idempotency**: `POST /api/orders` requires/accepts an `Idempotency-Key` header (scoped per user). Repeated requests with the same key return the original order without creating a duplicate.
- **Postgres is the source of truth**: Redis Pub/Sub is best-effort and can drop messages. On startup, the matching engine loads all `OPEN` orders from PostgreSQL and periodically sweeps for any missed `OPEN` orders.
- **Client reconnect recovery**: After a WebSocket reconnect, the client automatically resubscribes to its active symbols and refetches orders, wallet, and portfolio over REST.
- **Database constraints**: `CHECK` constraints prevent negative wallet balances, negative blocked funds, negative holding quantities, negative blocked quantities, `blocked_quantity <= quantity`, and invalid order quantities/prices.

## Real-Time Layer

- The simulator publishes a tick per symbol every 1 second (bounded random walk with integer paise prices) and persists/aggregates `1m`, `5m`, and `1d` candles in PostgreSQL.
- The WebSocket gateway authenticates connections using the `httpOnly` JWT cookie, validates the `Origin` header against `CLIENT_URL`, and handles `subscribe` / `unsubscribe`.
- Clients receive ticks **only for symbols they subscribed to**, and order updates **only for their own account**.
- Use WebSocket ping/pong heartbeats and client reconnection with exponential backoff + jitter.
- Drop stale ticks for slow clients (bounded per-socket `bufferedAmount` / send queue check).
- The gateway is stateless enough to run multiple replicas behind Nginx.
- The client batches incoming price updates (e.g., `requestAnimationFrame` / short interval flush) before dispatching to Redux.

## Security Requirements

- Validate every request input and WS message with **`zod`**.
- Use **parameterised SQL** exclusively (no string interpolation of user input).
- Rate limit auth and order endpoints.
- Restrict CORS strictly to `CLIENT_URL` with `credentials: true`.
- Keep secrets in `.env`; commit only `.env.example` containing `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `CLIENT_URL`.
- Never log secrets, passwords, or JWT tokens.

## Engineering Discipline

- No TODOs, stubs, or fake/mock UI data in place of real API calls.
- Never skip, delete, or weaken a test to make it pass.
- If a tool, dependency, or target is blocked, report it honestly.
- **Never invent or estimate benchmark results** — record only real measured k6 outputs in `loadtest/RESULTS.md` with machine specs, replica count, and test duration.
- Work in the 8 approved phases; after each phase: run tests, start the app, verify in the browser, fix failures, commit, report what works and what does not, and wait for review.
