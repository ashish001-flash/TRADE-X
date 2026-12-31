export const PAISE_PER_RUPEE = 100n;
export const INITIAL_WALLET_PAISE = 10_000_000n; // ₹1,00,000.00
export const MARKET_BUFFER_BPS = 200n; // 2%
const BPS_DENOMINATOR = 10_000n;

/**
 * Safely parse an integer paise value (BigInt, integer number, or numeric string) into BigInt.
 * Rejects floats, NaN, null/undefined, and non-numeric strings.
 */
export function toBigIntPaise(value, fieldName = 'amount') {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`${fieldName} must be a safe integer in paise`);
    }
    return BigInt(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new TypeError(`${fieldName} must be an integer string in paise`);
    }
    return BigInt(trimmed);
  }
  throw new TypeError(`${fieldName} must be a BigInt, safe integer, or integer string`);
}

export function toPositiveBigIntPaise(value, fieldName = 'amount') {
  const result = toBigIntPaise(value, fieldName);
  if (result <= 0n) {
    throw new RangeError(`${fieldName} must be greater than zero`);
  }
  return result;
}

export function toPositiveQuantity(value, fieldName = 'quantity') {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${fieldName} must be a positive safe integer`);
  }
  return value;
}

/**
 * Integer ceiling division for positive BigInts: ceil(numerator / denominator).
 */
export function ceilDivBigInt(numerator, denominator) {
  if (denominator <= 0n) {
    throw new RangeError('denominator must be positive');
  }
  if (numerator <= 0n) {
    return 0n;
  }
  return (numerator + denominator - 1n) / denominator;
}

/**
 * Integer half-up rounding division for non-negative numerator and positive denominator.
 */
export function roundDivBigInt(numerator, denominator) {
  if (denominator <= 0n) {
    throw new RangeError('denominator must be positive');
  }
  if (numerator >= 0n) {
    return (numerator + denominator / 2n) / denominator;
  }
  return -((-numerator + denominator / 2n) / denominator);
}

/**
 * Compute fill cost: quantity * fillPricePaise.
 */
export function calcFillCostPaise(quantity, fillPricePaise) {
  const qty = BigInt(toPositiveQuantity(quantity));
  const price = toPositiveBigIntPaise(fillPricePaise, 'fillPricePaise');
  return qty * price;
}

/**
 * BUY LIMIT blocks quantity * limitPricePaise.
 */
export function calcLimitBuyBlockPaise(quantity, limitPricePaise) {
  return calcFillCostPaise(quantity, limitPricePaise);
}

/**
 * BUY MARKET blocks base + ceil(base * 2 / 100) where base = quantity * lastPricePaise.
 */
export function calcMarketBuyBlockPaise(quantity, lastPricePaise) {
  const base = calcFillCostPaise(quantity, lastPricePaise);
  const buffer = ceilDivBigInt(base * MARKET_BUFFER_BPS, BPS_DENOMINATOR);
  return base + buffer;
}

/**
 * New weighted average buy price in paise using integer half-up rounding.
 */
export function calcWeightedAvgPricePaise(existingQty, existingAvgPaise, addedQty, fillPricePaise) {
  if (!Number.isSafeInteger(existingQty) || existingQty < 0) {
    throw new RangeError('existingQty must be a non-negative safe integer');
  }
  const addQty = toPositiveQuantity(addedQty, 'addedQty');
  const oldAvg = toBigIntPaise(existingAvgPaise, 'existingAvgPaise');
  if (oldAvg < 0n) {
    throw new RangeError('existingAvgPaise cannot be negative');
  }
  const fillPrice = toPositiveBigIntPaise(fillPricePaise, 'fillPricePaise');
  const totalQty = BigInt(existingQty + addQty);
  const totalCost = BigInt(existingQty) * oldAvg + BigInt(addQty) * fillPrice;
  return roundDivBigInt(totalCost, totalQty);
}

/**
 * Realised P&L in paise for selling `quantity` shares against `avgBuyPricePaise`.
 */
export function calcRealisedPnlPaise(quantity, avgBuyPricePaise, sellPricePaise) {
  const qty = BigInt(toPositiveQuantity(quantity));
  const avg = toBigIntPaise(avgBuyPricePaise, 'avgBuyPricePaise');
  const sell = toPositiveBigIntPaise(sellPricePaise, 'sellPricePaise');
  return (sell - avg) * qty;
}

/**
 * Unrealised P&L in paise for holding `quantity` shares at `lastPricePaise`.
 */
export function calcUnrealisedPnlPaise(quantity, avgBuyPricePaise, lastPricePaise) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError('quantity must be a non-negative safe integer');
  }
  if (quantity === 0) return 0n;
  const avg = toBigIntPaise(avgBuyPricePaise, 'avgBuyPricePaise');
  const ltp = toPositiveBigIntPaise(lastPricePaise, 'lastPricePaise');
  return (ltp - avg) * BigInt(quantity);
}

/**
 * Determine whether a limit or market order is eligible to fill at `marketPricePaise`.
 */
export function isOrderEligibleToFill({ side, orderType, limitPricePaise }, marketPricePaise) {
  const market = toPositiveBigIntPaise(marketPricePaise, 'marketPricePaise');
  if (orderType === 'MARKET') {
    return true;
  }
  const limit = toPositiveBigIntPaise(limitPricePaise, 'limitPricePaise');
  if (side === 'BUY') {
    return market <= limit;
  }
  if (side === 'SELL') {
    return market >= limit;
  }
  throw new TypeError(`Unsupported order side: ${side}`);
}

/**
 * Format BigInt paise as a decimal rupee string without floating-point arithmetic.
 * Example: 10000050n -> "100000.50", -250n -> "-2.50"
 */
export function formatPaiseToRupees(value) {
  const paise = toBigIntPaise(value);
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / PAISE_PER_RUPEE;
  const frac = (abs % PAISE_PER_RUPEE).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${rupees}.${frac}`;
}

/**
 * Serialize a BigInt paise value safely for JSON API responses.
 */
export function paiseToJson(value) {
  const paise = toBigIntPaise(value);
  return paise.toString();
}
