import { Router } from 'express';
import { paiseToJson } from '../../shared/money.js';
import { candleQuerySchema, stockSearchQuerySchema, symbolSchema } from '../../shared/validation.js';
import { AppError, asyncHandler, validateQuery } from '../middleware/errors.js';

export function formatStockRow(row) {
  return {
    symbol: row.symbol,
    name: row.name,
    exchange: row.exchange,
    sector: row.sector,
    lotSize: row.lot_size,
    tickSizePaise: paiseToJson(row.tick_size_paise),
    lastPricePaise: paiseToJson(row.last_price_paise),
    prevClosePaise: paiseToJson(row.prev_close_paise),
    dayOpenPaise: paiseToJson(row.day_open_paise),
    dayHighPaise: paiseToJson(row.day_high_paise),
    dayLowPaise: paiseToJson(row.day_low_paise),
    dayVolume: String(row.day_volume),
    updatedAt: row.updated_at,
  };
}

export function createStocksRouter({ pool }) {
  const router = Router();

  router.get(
    '/',
    validateQuery(stockSearchQuerySchema),
    asyncHandler(async (req, res) => {
      const { q, limit } = req.validatedQuery;
      let result;
      if (q) {
        const pattern = `%${q}%`;
        result = await pool.query(
          `SELECT symbol, name, exchange, sector, lot_size, tick_size_paise,
                  last_price_paise, prev_close_paise, day_open_paise,
                  day_high_paise, day_low_paise, day_volume, updated_at
           FROM stocks
           WHERE symbol ILIKE $1 OR name ILIKE $1 OR sector ILIKE $1
           ORDER BY symbol ASC
           LIMIT $2`,
          [pattern, limit]
        );
      } else {
        result = await pool.query(
          `SELECT symbol, name, exchange, sector, lot_size, tick_size_paise,
                  last_price_paise, prev_close_paise, day_open_paise,
                  day_high_paise, day_low_paise, day_volume, updated_at
           FROM stocks
           ORDER BY symbol ASC
           LIMIT $1`,
          [limit]
        );
      }
      return res.json({ stocks: result.rows.map(formatStockRow) });
    })
  );

  router.get(
    '/:symbol',
    asyncHandler(async (req, res) => {
      const parsed = symbolSchema.safeParse(req.params.symbol);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_SYMBOL', 'Invalid stock symbol');
      }
      const result = await pool.query(
        `SELECT symbol, name, exchange, sector, lot_size, tick_size_paise,
                last_price_paise, prev_close_paise, day_open_paise,
                day_high_paise, day_low_paise, day_volume, updated_at
         FROM stocks
         WHERE symbol = $1`,
        [parsed.data]
      );
      if (result.rows.length === 0) {
        throw new AppError(404, 'STOCK_NOT_FOUND', `Stock ${parsed.data} not found`);
      }
      return res.json({ stock: formatStockRow(result.rows[0]) });
    })
  );

  router.get(
    '/:symbol/candles',
    validateQuery(candleQuerySchema),
    asyncHandler(async (req, res) => {
      const parsed = symbolSchema.safeParse(req.params.symbol);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_SYMBOL', 'Invalid stock symbol');
      }
      const { timeframe, limit } = req.validatedQuery;

      const stockCheck = await pool.query('SELECT symbol FROM stocks WHERE symbol = $1', [
        parsed.data,
      ]);
      if (stockCheck.rows.length === 0) {
        throw new AppError(404, 'STOCK_NOT_FOUND', `Stock ${parsed.data} not found`);
      }

      const result = await pool.query(
        `SELECT bucket_time, open_paise, high_paise, low_paise, close_paise, volume
         FROM (
           SELECT bucket_time, open_paise, high_paise, low_paise, close_paise, volume
           FROM candles
           WHERE symbol = $1 AND timeframe = $2
           ORDER BY bucket_time DESC
           LIMIT $3
         ) sub
         ORDER BY bucket_time ASC`,
        [parsed.data, timeframe, limit]
      );

      return res.json({
        symbol: parsed.data,
        timeframe,
        candles: result.rows.map((r) => ({
          time: Math.floor(new Date(r.bucket_time).getTime() / 1000),
          bucketTime: r.bucket_time,
          openPaise: paiseToJson(r.open_paise),
          highPaise: paiseToJson(r.high_paise),
          lowPaise: paiseToJson(r.low_paise),
          closePaise: paiseToJson(r.close_paise),
          volume: String(r.volume),
        })),
      });
    })
  );

  return router;
}
