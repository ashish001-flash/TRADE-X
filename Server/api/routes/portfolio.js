import { Router } from 'express';
import { calcUnrealisedPnlPaise, paiseToJson } from '../../shared/money.js';
import { asyncHandler } from '../middleware/errors.js';

export function createPortfolioRouter({ pool, requireAuth }) {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const [holdingsRes, tradesRes] = await Promise.all([
        pool.query(
          `SELECT h.symbol, h.quantity, h.blocked_quantity, h.avg_price_paise,
                  h.realised_pnl_paise, h.version, h.updated_at,
                  s.name, s.last_price_paise, s.prev_close_paise
           FROM holdings h
           JOIN stocks s ON s.symbol = h.symbol
           WHERE h.user_id = $1
           ORDER BY h.symbol ASC`,
          [req.user.id]
        ),
        pool.query(
          `SELECT t.symbol, t.side, t.quantity, t.price_paise, t.total_paise,
                  t.realised_pnl_paise, t.executed_at,
                  s.name, s.last_price_paise
           FROM trades t
           JOIN stocks s ON s.symbol = t.symbol
           WHERE t.user_id = $1 AND t.trading_day = CURRENT_DATE
           ORDER BY t.executed_at ASC`,
          [req.user.id]
        ),
      ]);

      let totalInvested = 0n;
      let totalCurrentValue = 0n;
      let totalUnrealised = 0n;
      let totalRealised = 0n;
      let totalDayPnl = 0n;

      const holdings = [];
      for (const row of holdingsRes.rows) {
        const qty = Number(row.quantity);
        const blockedQty = Number(row.blocked_quantity);
        const avgPrice = BigInt(row.avg_price_paise);
        const lastPrice = BigInt(row.last_price_paise);
        const prevClose = BigInt(row.prev_close_paise);
        const realised = BigInt(row.realised_pnl_paise);
        totalRealised += realised;

        if (qty === 0) {
          continue;
        }

        const invested = avgPrice * BigInt(qty);
        const currentValue = lastPrice * BigInt(qty);
        const unrealised = calcUnrealisedPnlPaise(qty, avgPrice, lastPrice);
        const dayChange = (lastPrice - prevClose) * BigInt(qty);

        totalInvested += invested;
        totalCurrentValue += currentValue;
        totalUnrealised += unrealised;
        totalDayPnl += dayChange;

        holdings.push({
          symbol: row.symbol,
          name: row.name,
          quantity: qty,
          blockedQuantity: blockedQty,
          availableQuantity: qty - blockedQty,
          avgPricePaise: paiseToJson(avgPrice),
          lastPricePaise: paiseToJson(lastPrice),
          prevClosePaise: paiseToJson(prevClose),
          investedPaise: paiseToJson(invested),
          currentValuePaise: paiseToJson(currentValue),
          unrealisedPnlPaise: paiseToJson(unrealised),
          realisedPnlPaise: paiseToJson(realised),
          dayPnlPaise: paiseToJson(dayChange),
          version: row.version,
        });
      }

      // Derive today's intraday positions from today's trades
      const posMap = new Map();
      for (const t of tradesRes.rows) {
        if (!posMap.has(t.symbol)) {
          posMap.set(t.symbol, {
            symbol: t.symbol,
            name: t.name,
            buyQuantity: 0,
            buyValuePaise: 0n,
            sellQuantity: 0,
            sellValuePaise: 0n,
            realisedPnlPaise: 0n,
            lastPricePaise: BigInt(t.last_price_paise),
          });
        }
        const p = posMap.get(t.symbol);
        const qty = Number(t.quantity);
        const total = BigInt(t.total_paise);
        if (t.side === 'BUY') {
          p.buyQuantity += qty;
          p.buyValuePaise += total;
        } else {
          p.sellQuantity += qty;
          p.sellValuePaise += total;
          p.realisedPnlPaise += BigInt(t.realised_pnl_paise);
        }
      }

      const positions = Array.from(posMap.values()).map((p) => {
        const netQty = p.buyQuantity - p.sellQuantity;
        const avgBuy = p.buyQuantity > 0 ? p.buyValuePaise / BigInt(p.buyQuantity) : 0n;
        const mtm =
          netQty > 0
            ? (p.lastPricePaise - avgBuy) * BigInt(netQty)
            : 0n;
        return {
          symbol: p.symbol,
          name: p.name,
          buyQuantity: p.buyQuantity,
          buyValuePaise: paiseToJson(p.buyValuePaise),
          sellQuantity: p.sellQuantity,
          sellValuePaise: paiseToJson(p.sellValuePaise),
          netQuantity: netQty,
          avgBuyPricePaise: paiseToJson(avgBuy),
          lastPricePaise: paiseToJson(p.lastPricePaise),
          realisedPnlPaise: paiseToJson(p.realisedPnlPaise),
          unrealisedPnlPaise: paiseToJson(mtm),
          totalPnlPaise: paiseToJson(p.realisedPnlPaise + mtm),
        };
      });

      return res.json({
        holdings,
        positions,
        summary: {
          totalInvestedPaise: paiseToJson(totalInvested),
          currentValuePaise: paiseToJson(totalCurrentValue),
          unrealisedPnlPaise: paiseToJson(totalUnrealised),
          realisedPnlPaise: paiseToJson(totalRealised),
          dayPnlPaise: paiseToJson(totalDayPnl),
        },
      });
    })
  );

  return router;
}
