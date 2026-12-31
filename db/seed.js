import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { SEED_STOCKS, generateSeedCandles } from './stocksData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(repoRoot, '.env') });

const { Pool } = pg;

export async function runSeed(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run seeds');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const nowMs = Date.now();
  let totalCandles = 0;

  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (const stock of SEED_STOCKS) {
        const { candles, snapshot } = generateSeedCandles(stock, nowMs);

        await client.query(
          `INSERT INTO stocks (
            symbol, name, exchange, sector, lot_size, tick_size_paise,
            base_price_paise, last_price_paise, prev_close_paise,
            day_open_paise, day_high_paise, day_low_paise, day_volume, updated_at
          ) VALUES (
            $1, $2, 'NSE', $3, 1, 5,
            $4, $5, $6,
            $7, $8, $9, $10, NOW()
          )
          ON CONFLICT (symbol) DO NOTHING`,
          [
            stock.symbol,
            stock.name,
            stock.sector,
            stock.basePricePaise,
            snapshot.lastPricePaise,
            snapshot.prevClosePaise,
            snapshot.dayOpenPaise,
            snapshot.dayHighPaise,
            snapshot.dayLowPaise,
            snapshot.dayVolume,
          ]
        );

        // Batch insert candles using UNNEST for fast idempotent seeding
        const symbols = [];
        const timeframes = [];
        const bucketTimes = [];
        const opens = [];
        const highs = [];
        const lows = [];
        const closes = [];
        const volumes = [];

        for (const c of candles) {
          symbols.push(c.symbol);
          timeframes.push(c.timeframe);
          bucketTimes.push(c.bucketTime.toISOString());
          opens.push(c.openPaise);
          highs.push(c.highPaise);
          lows.push(c.lowPaise);
          closes.push(c.closePaise);
          volumes.push(c.volume);
        }

        await client.query(
          `INSERT INTO candles (
            symbol, timeframe, bucket_time,
            open_paise, high_paise, low_paise, close_paise, volume
          )
          SELECT * FROM UNNEST (
            $1::text[],
            $2::text[],
            $3::timestamptz[],
            $4::bigint[],
            $5::bigint[],
            $6::bigint[],
            $7::bigint[],
            $8::bigint[]
          )
          ON CONFLICT (symbol, timeframe, bucket_time) DO NOTHING`,
          [symbols, timeframes, bucketTimes, opens, highs, lows, closes, volumes]
        );

        totalCandles += candles.length;
      }

      await client.query('COMMIT');
      console.log(`Seed complete: ${SEED_STOCKS.length} stocks, ${totalCandles} candles prepared.`);
      return { stocks: SEED_STOCKS.length, candles: totalCandles };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err.message);
      process.exit(1);
    });
}
