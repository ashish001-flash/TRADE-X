import { CHANNELS } from '../shared/channels.js';
import { safePublish } from '../shared/redis.js';

export const TIMEFRAMES = [
  { name: '1m', bucketSeconds: 60 },
  { name: '5m', bucketSeconds: 300 },
  { name: '1d', bucketSeconds: 86400 },
];

export function floorBucketTime(epochMs, bucketSeconds) {
  const sec = Math.floor(epochMs / 1000);
  return new Date(Math.floor(sec / bucketSeconds) * bucketSeconds * 1000);
}

/**
 * Pure integer-paise bounded random walk step.
 * Keeps price within [70%, 130%] of basePricePaise and snaps to tickSizePaise.
 */
export function computeNextTick(stock, rng = Math.random, publishedAt = Date.now()) {
  const tickSize = BigInt(stock.tickSizePaise ?? stock.tick_size_paise ?? 5);
  const base = BigInt(stock.basePricePaise ?? stock.base_price_paise);
  const current = BigInt(stock.lastPricePaise ?? stock.last_price_paise);
  const prevClose = BigInt(stock.prevClosePaise ?? stock.prev_close_paise);
  const dayOpen = BigInt(stock.dayOpenPaise ?? stock.day_open_paise);
  const dayHigh = BigInt(stock.dayHighPaise ?? stock.day_high_paise);
  const dayLow = BigInt(stock.dayLowPaise ?? stock.day_low_paise);
  const dayVolume = BigInt(stock.dayVolume ?? stock.day_volume ?? 0);

  const minPrice = (base * 70n) / 100n > tickSize ? (base * 70n) / 100n : tickSize;
  const maxPrice = (base * 130n) / 100n;

  // Bounded step: -40 bps to +40 bps per second
  const moveBps = BigInt(Math.floor((rng() * 2 - 1) * 40));
  let rawNext = current + (current * moveBps) / 10_000n;

  // Slight mean reversion near bounds
  if (rawNext < minPrice) rawNext = minPrice;
  if (rawNext > maxPrice) rawNext = maxPrice;

  // Snap to tick size (integer rounding)
  const remainder = rawNext % tickSize;
  let nextPrice = remainder >= (tickSize + 1n) / 2n ? rawNext + (tickSize - remainder) : rawNext - remainder;
  if (nextPrice < tickSize) nextPrice = tickSize;

  const tickVolume = BigInt(Math.max(10, Math.floor(50 + rng() * 450)));
  const newHigh = nextPrice > dayHigh ? nextPrice : dayHigh;
  const newLow = nextPrice < dayLow ? nextPrice : dayLow;
  const newVolume = dayVolume + tickVolume;

  return {
    symbol: stock.symbol,
    pricePaise: nextPrice.toString(),
    prevClosePaise: prevClose.toString(),
    openPaise: dayOpen.toString(),
    highPaise: newHigh.toString(),
    lowPaise: newLow.toString(),
    volume: newVolume.toString(),
    tickVolume: tickVolume.toString(),
    publishedAt,
  };
}

export async function persistTick(pool, tick) {
  const bucketMs = tick.publishedAt;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE stocks
       SET last_price_paise = $1,
           day_high_paise = GREATEST(day_high_paise, $1),
           day_low_paise = LEAST(day_low_paise, $1),
           day_volume = day_volume + $2,
           updated_at = NOW()
       WHERE symbol = $3`,
      [tick.pricePaise, tick.tickVolume, tick.symbol]
    );

    for (const tf of TIMEFRAMES) {
      const bucketTime = floorBucketTime(bucketMs, tf.bucketSeconds).toISOString();
      await client.query(
        `INSERT INTO candles (
          symbol, timeframe, bucket_time,
          open_paise, high_paise, low_paise, close_paise, volume
        ) VALUES ($1, $2, $3, $4, $4, $4, $4, $5)
        ON CONFLICT (symbol, timeframe, bucket_time) DO UPDATE SET
          high_paise = GREATEST(candles.high_paise, EXCLUDED.close_paise),
          low_paise = LEAST(candles.low_paise, EXCLUDED.close_paise),
          close_paise = EXCLUDED.close_paise,
          volume = candles.volume + EXCLUDED.volume`,
        [tick.symbol, tf.name, bucketTime, tick.pricePaise, tick.tickVolume]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
  }
}

export function createSimulator({ pool, redisClient, logger, intervalMs = 1000, rng = Math.random }) {
  let stocks = [];
  let timer = null;
  let running = false;

  async function loadStocks() {
    const res = await pool.query(
      `SELECT symbol, tick_size_paise, base_price_paise, last_price_paise,
              prev_close_paise, day_open_paise, day_high_paise, day_low_paise, day_volume
       FROM stocks
       ORDER BY symbol ASC`
    );
    stocks = res.rows;
    logger.info('Simulator loaded stocks', { count: stocks.length });
  }

  async function step() {
    if (stocks.length === 0) return [];
    const now = Date.now();
    const ticks = [];

    for (const stock of stocks) {
      const tick = computeNextTick(stock, rng, now);
      stock.last_price_paise = tick.pricePaise;
      stock.day_high_paise = tick.highPaise;
      stock.day_low_paise = tick.lowPaise;
      stock.day_volume = tick.volume;
      ticks.push(tick);

      // Publish first for minimal tick-to-client delivery latency
      await Promise.all([
        safePublish(redisClient, CHANNELS.ticksSymbol(tick.symbol), tick, logger),
        safePublish(redisClient, CHANNELS.ticksAll, tick, logger),
      ]);
    }

    // Persist candle & stock snapshots asynchronously within the same cycle
    await Promise.all(
      ticks.map((tick) =>
        persistTick(pool, tick).catch((err) =>
          logger.error('Failed to persist tick', { symbol: tick.symbol, err })
        )
      )
    );

    return ticks;
  }

  async function start() {
    await loadStocks();
    running = true;
    timer = setInterval(() => {
      if (!running) return;
      step().catch((err) => logger.error('Simulator step failed', { err }));
    }, intervalMs);
    logger.info('Market simulator started', { intervalMs, symbols: stocks.length });
  }

  function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { loadStocks, step, start, stop };
}
