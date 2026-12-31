import { describe, it, expect } from 'vitest';
import { SEED_STOCKS, generateSeedCandles } from '../stocksData.js';

describe('seed stock data & candles', () => {
  it('contains 50 unique NSE equities with positive integer paise base prices', () => {
    expect(SEED_STOCKS).toHaveLength(50);
    const symbols = new Set(SEED_STOCKS.map((s) => s.symbol));
    expect(symbols.size).toBe(50);
    for (const s of SEED_STOCKS) {
      expect(Number.isSafeInteger(s.basePricePaise)).toBe(true);
      expect(s.basePricePaise).toBeGreaterThan(0);
      expect(s.symbol).toMatch(/^[A-Z0-9&-]+$/);
    }
  });

  it('generates deterministic valid OHLCV candles for 1m, 5m, and 1d', () => {
    const fixedNow = Date.UTC(2026, 0, 15, 10, 0, 0);
    const first = generateSeedCandles(SEED_STOCKS[0], fixedNow);
    const second = generateSeedCandles(SEED_STOCKS[0], fixedNow);
    expect(first).toEqual(second);

    const byTf = { '1m': 0, '5m': 0, '1d': 0 };
    for (const c of first.candles) {
      byTf[c.timeframe] += 1;
      expect(Number.isSafeInteger(c.openPaise)).toBe(true);
      expect(Number.isSafeInteger(c.highPaise)).toBe(true);
      expect(Number.isSafeInteger(c.lowPaise)).toBe(true);
      expect(Number.isSafeInteger(c.closePaise)).toBe(true);
      expect(c.lowPaise).toBeGreaterThan(0);
      expect(c.highPaise).toBeGreaterThanOrEqual(c.lowPaise);
      expect(c.highPaise).toBeGreaterThanOrEqual(c.openPaise);
      expect(c.highPaise).toBeGreaterThanOrEqual(c.closePaise);
      expect(c.lowPaise).toBeLessThanOrEqual(c.openPaise);
      expect(c.lowPaise).toBeLessThanOrEqual(c.closePaise);
      expect(c.volume).toBeGreaterThanOrEqual(0);
    }
    expect(byTf['1m']).toBe(180);
    expect(byTf['5m']).toBe(120);
    expect(byTf['1d']).toBe(90);

    expect(first.snapshot.dayHighPaise).toBeGreaterThanOrEqual(first.snapshot.dayLowPaise);
    expect(first.snapshot.lastPricePaise).toBeGreaterThan(0);
  });
});
