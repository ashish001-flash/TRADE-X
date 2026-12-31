-- TradeX initial schema
-- All monetary values are stored strictly as BIGINT paise (1 INR = 100 paise).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Users & Wallets
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_email_lowercase CHECK (email = LOWER(email))
);

CREATE TABLE IF NOT EXISTS wallets (
  user_id         UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  available_paise BIGINT NOT NULL DEFAULT 10000000,
  blocked_paise   BIGINT NOT NULL DEFAULT 0,
  version         INTEGER NOT NULL DEFAULT 1,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT wallets_available_non_negative CHECK (available_paise >= 0),
  CONSTRAINT wallets_blocked_non_negative CHECK (blocked_paise >= 0),
  CONSTRAINT wallets_version_positive CHECK (version >= 1)
);

-- ---------------------------------------------------------------------------
-- Market Instruments & Candles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stocks (
  symbol          TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  exchange        TEXT NOT NULL DEFAULT 'NSE',
  sector          TEXT NOT NULL,
  lot_size        INTEGER NOT NULL DEFAULT 1,
  tick_size_paise BIGINT NOT NULL DEFAULT 5,
  base_price_paise BIGINT NOT NULL,
  last_price_paise BIGINT NOT NULL,
  prev_close_paise BIGINT NOT NULL,
  day_open_paise  BIGINT NOT NULL,
  day_high_paise  BIGINT NOT NULL,
  day_low_paise   BIGINT NOT NULL,
  day_volume      BIGINT NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stocks_lot_size_positive CHECK (lot_size > 0),
  CONSTRAINT stocks_tick_size_positive CHECK (tick_size_paise > 0),
  CONSTRAINT stocks_base_price_positive CHECK (base_price_paise > 0),
  CONSTRAINT stocks_last_price_positive CHECK (last_price_paise > 0),
  CONSTRAINT stocks_prev_close_positive CHECK (prev_close_paise > 0),
  CONSTRAINT stocks_day_open_positive CHECK (day_open_paise > 0),
  CONSTRAINT stocks_day_high_positive CHECK (day_high_paise > 0),
  CONSTRAINT stocks_day_low_positive CHECK (day_low_paise > 0),
  CONSTRAINT stocks_day_high_gte_low CHECK (day_high_paise >= day_low_paise),
  CONSTRAINT stocks_day_volume_non_negative CHECK (day_volume >= 0)
);

CREATE TABLE IF NOT EXISTS candles (
  symbol      TEXT NOT NULL REFERENCES stocks(symbol) ON DELETE CASCADE,
  timeframe   TEXT NOT NULL,
  bucket_time TIMESTAMPTZ NOT NULL,
  open_paise  BIGINT NOT NULL,
  high_paise  BIGINT NOT NULL,
  low_paise   BIGINT NOT NULL,
  close_paise BIGINT NOT NULL,
  volume      BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (symbol, timeframe, bucket_time),
  CONSTRAINT candles_timeframe_valid CHECK (timeframe IN ('1m', '5m', '1d')),
  CONSTRAINT candles_open_positive CHECK (open_paise > 0),
  CONSTRAINT candles_high_positive CHECK (high_paise > 0),
  CONSTRAINT candles_low_positive CHECK (low_paise > 0),
  CONSTRAINT candles_close_positive CHECK (close_paise > 0),
  CONSTRAINT candles_ohlc_bounds CHECK (
    high_paise >= low_paise
    AND high_paise >= open_paise
    AND high_paise >= close_paise
    AND low_paise <= open_paise
    AND low_paise <= close_paise
  ),
  CONSTRAINT candles_volume_non_negative CHECK (volume >= 0)
);

CREATE INDEX IF NOT EXISTS idx_candles_lookup
  ON candles (symbol, timeframe, bucket_time DESC);

-- ---------------------------------------------------------------------------
-- Watchlists
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS watchlists (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT watchlists_user_name_unique UNIQUE (user_id, name),
  CONSTRAINT watchlists_name_non_empty CHECK (LENGTH(TRIM(name)) > 0)
);

CREATE TABLE IF NOT EXISTS watchlist_items (
  watchlist_id UUID NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
  symbol       TEXT NOT NULL REFERENCES stocks(symbol) ON DELETE CASCADE,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (watchlist_id, symbol)
);

-- ---------------------------------------------------------------------------
-- Orders (Delivery only, no partial fills)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol               TEXT NOT NULL REFERENCES stocks(symbol),
  side                 TEXT NOT NULL,
  order_type           TEXT NOT NULL,
  quantity             INTEGER NOT NULL,
  limit_price_paise    BIGINT,
  blocked_paise        BIGINT NOT NULL DEFAULT 0,
  blocked_quantity     INTEGER NOT NULL DEFAULT 0,
  executed_price_paise BIGINT,
  status               TEXT NOT NULL DEFAULT 'OPEN',
  rejection_reason     TEXT,
  idempotency_key      TEXT,
  version              INTEGER NOT NULL DEFAULT 1,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  executed_at          TIMESTAMPTZ,
  CONSTRAINT orders_side_valid CHECK (side IN ('BUY', 'SELL')),
  CONSTRAINT orders_type_valid CHECK (order_type IN ('MARKET', 'LIMIT')),
  CONSTRAINT orders_quantity_positive CHECK (quantity > 0),
  CONSTRAINT orders_limit_price_consistent CHECK (
    (order_type = 'LIMIT' AND limit_price_paise IS NOT NULL AND limit_price_paise > 0)
    OR (order_type = 'MARKET' AND limit_price_paise IS NULL)
  ),
  CONSTRAINT orders_blocked_paise_non_negative CHECK (blocked_paise >= 0),
  CONSTRAINT orders_blocked_qty_non_negative CHECK (blocked_quantity >= 0),
  CONSTRAINT orders_executed_price_positive CHECK (executed_price_paise IS NULL OR executed_price_paise > 0),
  CONSTRAINT orders_status_valid CHECK (status IN ('OPEN', 'EXECUTED', 'CANCELLED', 'REJECTED')),
  CONSTRAINT orders_executed_requires_price CHECK (status <> 'EXECUTED' OR executed_price_paise IS NOT NULL),
  CONSTRAINT orders_version_positive CHECK (version >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_user_idempotency
  ON orders (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_open_symbol_side
  ON orders (symbol, side, created_at ASC)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_orders_user_created
  ON orders (user_id, created_at DESC);

-- Prevent any mutation of an order once it reaches a terminal state.
CREATE OR REPLACE FUNCTION prevent_terminal_order_update()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IN ('EXECUTED', 'CANCELLED', 'REJECTED') THEN
    RAISE EXCEPTION 'Cannot modify order % in terminal state %', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_orders_terminal_immutable ON orders;
CREATE TRIGGER trg_orders_terminal_immutable
  BEFORE UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION prevent_terminal_order_update();

-- ---------------------------------------------------------------------------
-- Holdings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS holdings (
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol             TEXT NOT NULL REFERENCES stocks(symbol),
  quantity           INTEGER NOT NULL DEFAULT 0,
  blocked_quantity   INTEGER NOT NULL DEFAULT 0,
  avg_price_paise    BIGINT NOT NULL DEFAULT 0,
  realised_pnl_paise BIGINT NOT NULL DEFAULT 0,
  version            INTEGER NOT NULL DEFAULT 1,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, symbol),
  CONSTRAINT holdings_quantity_non_negative CHECK (quantity >= 0),
  CONSTRAINT holdings_blocked_non_negative CHECK (blocked_quantity >= 0),
  CONSTRAINT holdings_blocked_lte_quantity CHECK (blocked_quantity <= quantity),
  CONSTRAINT holdings_avg_price_non_negative CHECK (avg_price_paise >= 0),
  CONSTRAINT holdings_version_positive CHECK (version >= 1)
);

-- ---------------------------------------------------------------------------
-- Trades (Single execution row per order; drives today's positions)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trades (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id           UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol             TEXT NOT NULL REFERENCES stocks(symbol),
  side               TEXT NOT NULL,
  quantity           INTEGER NOT NULL,
  price_paise        BIGINT NOT NULL,
  total_paise        BIGINT NOT NULL,
  realised_pnl_paise BIGINT NOT NULL DEFAULT 0,
  trading_day        DATE NOT NULL DEFAULT CURRENT_DATE,
  executed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT trades_side_valid CHECK (side IN ('BUY', 'SELL')),
  CONSTRAINT trades_quantity_positive CHECK (quantity > 0),
  CONSTRAINT trades_price_positive CHECK (price_paise > 0),
  CONSTRAINT trades_total_positive CHECK (total_paise > 0)
);

CREATE INDEX IF NOT EXISTS idx_trades_user_day
  ON trades (user_id, trading_day DESC, executed_at DESC);

-- ---------------------------------------------------------------------------
-- Double-Entry Ledger (Immutable audit log for every wallet change)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ledger_entries (
  id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id                      UUID REFERENCES orders(id) ON DELETE RESTRICT,
  entry_type                    TEXT NOT NULL,
  delta_available_paise         BIGINT NOT NULL,
  delta_blocked_paise           BIGINT NOT NULL,
  balance_after_available_paise BIGINT NOT NULL,
  balance_after_blocked_paise   BIGINT NOT NULL,
  description                   TEXT NOT NULL,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ledger_entry_type_valid CHECK (
    entry_type IN (
      'INITIAL_CREDIT',
      'ORDER_BLOCK',
      'ORDER_RELEASE',
      'ORDER_FILL_BUY',
      'ORDER_FILL_SELL',
      'ORDER_REJECT_RELEASE',
      'ORDER_CANCEL_RELEASE'
    )
  ),
  CONSTRAINT ledger_after_available_non_negative CHECK (balance_after_available_paise >= 0),
  CONSTRAINT ledger_after_blocked_non_negative CHECK (balance_after_blocked_paise >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_unique_order_fill
  ON ledger_entries (order_id, entry_type)
  WHERE entry_type IN ('ORDER_FILL_BUY', 'ORDER_FILL_SELL');

CREATE INDEX IF NOT EXISTS idx_ledger_user_created
  ON ledger_entries (user_id, created_at DESC);

-- Enforce immutability of ledger rows.
CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only; % is not allowed', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_no_update_delete ON ledger_entries;
CREATE TRIGGER trg_ledger_no_update_delete
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_ledger_mutation();
