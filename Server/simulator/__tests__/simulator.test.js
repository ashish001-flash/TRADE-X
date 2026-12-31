import { describe, expect, it } from 'vitest';
import { computeNextTick, floorBucketTime } from '../engine.js';

describe('market simulator engine', () => {
  it('generates bounded integer-paise ticks snapped to tick size', () => {
    const stock = {
      symbol: 'RELIANCE',
      tick_size_paise: '5',
      base_price_paise: '250000',
      last_price_paise: '250000',
      prev_close_paise: '248000',
      day_open_paise: '249000',
      day_high_paise: '251000',
      day_low_paise: '247000',
      day_volume: '10000',
    };

    const tick = computeNextTick(stock, () => 0.9, 1700000000000);
    const price = BigInt(tick.pricePaise);
    expect(price % 5n).toBe(0n);
    expect(price).toBeGreaterThanOrEqual(175000n); // 70%
    expect(price).toBeLessThanOrEqual(325000n); // 130%
    expect(BigInt(tick.volume)).toBeGreaterThan(10000n);
    expect(tick.publishedAt).toBe(1700000000000);
  });

  it('floors timestamps cleanly to 1m, 5m, and 1d buckets', () => {
    const ms = Date.UTC(2026, 5, 1, 10, 7, 43);
    expect(floorBucketTime(ms, 60).toISOString()).toBe('2026-06-01T10:07:00.000Z');
    expect(floorBucketTime(ms, 300).toISOString()).toBe('2026-06-01T10:05:00.000Z');
    expect(floorBucketTime(ms, 86400).toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
});
