import { describe, it, expect } from 'vitest';
import {
  INITIAL_WALLET_PAISE,
  calcFillCostPaise,
  calcLimitBuyBlockPaise,
  calcMarketBuyBlockPaise,
  calcWeightedAvgPricePaise,
  calcRealisedPnlPaise,
  calcUnrealisedPnlPaise,
  isOrderEligibleToFill,
  ceilDivBigInt,
  formatPaiseToRupees,
  toBigIntPaise,
} from '../money.js';

describe('money utilities (integer paise / BigInt)', () => {
  it('initial wallet equals ₹1,00,000 (10,000,000 paise)', () => {
    expect(INITIAL_WALLET_PAISE).toBe(10_000_000n);
    expect(formatPaiseToRupees(INITIAL_WALLET_PAISE)).toBe('100000.00');
  });

  it('rejects floating-point numbers and malformed strings', () => {
    expect(() => toBigIntPaise(100.5)).toThrow(RangeError);
    expect(() => toBigIntPaise(NaN)).toThrow(RangeError);
    expect(() => toBigIntPaise('100.50')).toThrow(TypeError);
    expect(() => toBigIntPaise('abc')).toThrow(TypeError);
  });

  it('computes ceiling division accurately', () => {
    expect(ceilDivBigInt(100n, 100n)).toBe(1n);
    expect(ceilDivBigInt(101n, 100n)).toBe(2n);
    expect(ceilDivBigInt(0n, 100n)).toBe(0n);
  });

  it('computes BUY LIMIT and BUY MARKET block amounts with 2% ceiling buffer', () => {
    expect(calcLimitBuyBlockPaise(10, 250000n)).toBe(2_500_000n);
    // Exact 2% (divisible by 100)
    expect(calcMarketBuyBlockPaise(10, 250000n)).toBe(2_550_000n);
    // Non-exact 2%: base = 1 * 101 = 101, 101 * 200 / 10000 = 2.02 -> ceil = 3 -> 104
    expect(calcMarketBuyBlockPaise(1, 101n)).toBe(104n);
    expect(calcFillCostPaise(5, 19995n)).toBe(99_975n);
  });

  it('computes weighted average buy price with integer half-up rounding', () => {
    // First buy: 10 @ 10000 paise -> 10000
    expect(calcWeightedAvgPricePaise(0, 0n, 10, 10000n)).toBe(10000n);
    // Second buy: 10 @ 12000 paise -> (100000 + 120000) / 20 = 11000
    expect(calcWeightedAvgPricePaise(10, 10000n, 10, 12000n)).toBe(11000n);
    // Rounding case: 2 @ 100 + 1 @ 101 -> 301 / 3 = 100.33 -> 100
    expect(calcWeightedAvgPricePaise(2, 100n, 1, 101n)).toBe(100n);
    // Rounding case: 1 @ 100 + 2 @ 101 -> 302 / 3 = 100.66 -> 101
    expect(calcWeightedAvgPricePaise(1, 100n, 2, 101n)).toBe(101n);
  });

  it('computes realised and unrealised P&L accurately', () => {
    // Buy at 10000, sell 5 at 12500 -> +12500 paise
    expect(calcRealisedPnlPaise(5, 10000n, 12500n)).toBe(12_500n);
    // Loss case: buy at 10000, sell 4 at 9500 -> -2000 paise
    expect(calcRealisedPnlPaise(4, 10000n, 9500n)).toBe(-2_000n);
    expect(formatPaiseToRupees(-250n)).toBe('-2.50');
    expect(formatPaiseToRupees(-5n)).toBe('-0.05');

    expect(calcUnrealisedPnlPaise(0, 10000n, 15000n)).toBe(0n);
    expect(calcUnrealisedPnlPaise(10, 10000n, 10250n)).toBe(2_500n);
    expect(calcUnrealisedPnlPaise(10, 10000n, 9800n)).toBe(-2_000n);
  });

  it('evaluates limit and market order eligibility rules', () => {
    expect(isOrderEligibleToFill({ side: 'BUY', orderType: 'MARKET' }, 50000n)).toBe(true);
    expect(isOrderEligibleToFill({ side: 'SELL', orderType: 'MARKET' }, 50000n)).toBe(true);

    expect(isOrderEligibleToFill({ side: 'BUY', orderType: 'LIMIT', limitPricePaise: 10000n }, 10000n)).toBe(true);
    expect(isOrderEligibleToFill({ side: 'BUY', orderType: 'LIMIT', limitPricePaise: 10000n }, 9995n)).toBe(true);
    expect(isOrderEligibleToFill({ side: 'BUY', orderType: 'LIMIT', limitPricePaise: 10000n }, 10005n)).toBe(false);

    expect(isOrderEligibleToFill({ side: 'SELL', orderType: 'LIMIT', limitPricePaise: 10000n }, 10000n)).toBe(true);
    expect(isOrderEligibleToFill({ side: 'SELL', orderType: 'LIMIT', limitPricePaise: 10000n }, 10005n)).toBe(true);
    expect(isOrderEligibleToFill({ side: 'SELL', orderType: 'LIMIT', limitPricePaise: 10000n }, 9995n)).toBe(false);
  });
});
