# TradeX Architecture

![TradeX Architecture](docs/images/architecture.svg)

TradeX is a real-time paper trading platform using **simulated market data and virtual money only**. All monetary calculations use integer **`BIGINT` paise** (`₹1 = 100 paise`).

## Services

| Service | Path | Responsibility |
|---|---|---|
| **Client** | `client/` | React 19, Vite, Redux Toolkit, React Router, Tailwind CSS, TradingView Lightweight Charts v5 (`CandlestickSeries` + `HistogramSeries`). Connects via cookie-authenticated REST (`/api`) and native WebSocket (`/ws`). |
| **API** | `server/api/` | Express 5 REST server. Handles auth (`bcrypt` + `httpOnly` `SameSite=Lax` JWT cookie), wallet & immutable ledger, stock search, candle history, watchlists, orders (with `Idempotency-Key`, funds/share blocking, modify/cancel), and portfolio P&L. |
| **Gateway** | `server/gateway/` | Stateless `ws` server scaled horizontally behind Nginx (`least_conn`). Validates `Origin` and JWT cookie on upgrade, ref-counts Redis Pub/Sub subscriptions (`ticks:<SYMBOL>`, `orders:user:<USER_ID>`), runs ping/pong heartbeats, and drops stale ticks for slow clients. |
| **Simulator** | `server/simulator/` | Generates bounded integer-paise random-walk ticks every 1s for 50 NSE symbols, publishes `publishedAt`-stamped ticks to Redis, and persists/aggregates `1m`, `5m`, and `1d` OHLCV candles in PostgreSQL. |
| **Matching Engine** | `server/engine/` | Horizontally scalable worker (2 replicas in Compose). Executes `OPEN` orders atomically inside a single PostgreSQL transaction using `SELECT ... FOR UPDATE SKIP LOCKED`, optimistic `version` checks, `trades` uniqueness, and immutable `ledger_entries`. Loads `OPEN` orders on startup and sweeps PostgreSQL periodically so dropped Redis messages never strand an order. |
| **Shared** | `server/shared/` | Config validation (`zod`), `BigInt` paise math (`money.js`), structured redacted logger, `pg` pool/transaction/retry helpers, Redis helpers, and auth utilities. |
| **DB Init** | `db/` | Idempotent SQL migration runner (`001_init.sql`) and deterministic 50-stock + candle history seed script. |

## Source of Truth & Correctness Guarantees

1. **PostgreSQL is authoritative; Redis is best-effort**: All balances, orders, holdings, trades, and ledger entries commit to PostgreSQL. Redis Pub/Sub accelerates delivery but can drop messages without corrupting state.
2. **Optimistic concurrency control**: `wallets`, `holdings`, and `orders` carry `version INTEGER NOT NULL DEFAULT 1`. Updates assert `WHERE version = $expected` and retry on conflict (`OptimisticLockError`, `40001`, `40P01`).
3. **Exactly-once order execution**: Protected by three layers:
   - `SELECT ... FROM orders WHERE id = $1 AND status = 'OPEN' FOR UPDATE SKIP LOCKED`
   - `UNIQUE (order_id)` on `trades`
   - Partial `UNIQUE (order_id, entry_type)` on `ledger_entries` for fill entries
4. **Immutable ledger & terminal order states**: PostgreSQL triggers block updates/deletes on `ledger_entries` and block mutations on `orders` once `status IN ('EXECUTED', 'CANCELLED', 'REJECTED')`.
5. **Idempotency**: `POST /api/orders` checks `(user_id, idempotency_key)` inside the order creation transaction and returns the original order with `X-Idempotent-Replay: true` on replay.
6. **Client reconnect recovery**: `TradeXWsClient` reconnects with exponential backoff + jitter, automatically re-subscribes to active symbols, and triggers REST refetches of orders, wallet, portfolio, and ledger.

## Redis Pub/Sub Channels

| Channel | Publisher | Subscribers | Purpose |
|---|---|---|---|
| `ticks:<SYMBOL>` | `simulator` | `gateway` | Fan out ticks only to sockets subscribed to `<SYMBOL>` |
| `ticks:all` | `simulator` | `engine` | Low-latency trigger for eligible `OPEN` limit/market orders |
| `order.events` | `api` | `engine` | Wake matching engine on `CREATED` / `MODIFIED` orders |
| `orders:user:<USER_ID>` | `api`, `engine` | `gateway` | Deliver real-time order updates strictly to that user's sockets |

## REST & WebSocket Summary

- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Market**: `GET /api/stocks?q=`, `GET /api/stocks/:symbol`, `GET /api/stocks/:symbol/candles?timeframe=1m|5m|1d`
- **Watchlists**: `GET/POST /api/watchlists`, `PATCH/DELETE /api/watchlists/:id`, `POST /api/watchlists/:id/items`, `DELETE /api/watchlists/:id/items/:symbol`
- **Orders**: `GET/POST /api/orders` (`Idempotency-Key` header), `GET/PATCH/DELETE /api/orders/:id`
- **Wallet & Portfolio**: `GET /api/wallet`, `GET /api/wallet/ledger`, `GET /api/portfolio`
- **Health**: `GET /api/health`
- **WebSocket (`/ws`)**: Client sends `subscribe` / `unsubscribe` / `ping`; server sends `connected` / `subscribed` / `tick` / `order_update` / `pong` / `error`.

## Security Controls

- All REST bodies/queries/params and WS messages are validated with `zod`.
- All SQL queries are parameterised (`$1, $2, ...`).
- `helmet` security headers and CORS strictly restricted to `CLIENT_URL` with `credentials: true`.
- Rate limiting on `/api/auth/*` and `/api/orders*`.
- Passwords hashed with `bcrypt` (cost 10); JWT stored only in `httpOnly`, `SameSite=Lax` cookie; logger redacts sensitive keys.
