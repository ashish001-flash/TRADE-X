const PAISE_PER_RUPEE = 100n;

export function toBigIntPaise(value) {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return 0n;
    return BigInt(trimmed);
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  return 0n;
}

/**
 * Format BigInt paise as Indian currency string without floating-point math.
 * Example: 10000000n -> "₹1,00,000.00"
 */
export function formatINR(value, { showSign = false } = {}) {
  const paise = toBigIntPaise(value);
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / PAISE_PER_RUPEE;
  const frac = (abs % PAISE_PER_RUPEE).toString().padStart(2, '0');

  const wholeStr = whole.toString();
  let formattedWhole;
  if (wholeStr.length <= 3) {
    formattedWhole = wholeStr;
  } else {
    const lastThree = wholeStr.slice(-3);
    const rest = wholeStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    formattedWhole = `${rest},${lastThree}`;
  }

  const prefix = negative ? '-' : showSign && paise > 0n ? '+' : '';
  return `${prefix}₹${formattedWhole}.${frac}`;
}

export function formatRupeePlain(value) {
  const paise = toBigIntPaise(value);
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / PAISE_PER_RUPEE;
  const frac = (abs % PAISE_PER_RUPEE).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

/**
 * Convert a rupee decimal string (e.g. "2500.50") to exact BigInt paise string without floats.
 */
export function rupeeInputToPaiseString(input) {
  const trimmed = String(input ?? '').trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const fracStr = (match[2] || '').padEnd(2, '0');
  const paise = whole * 100n + BigInt(fracStr);
  return paise > 0n ? paise.toString() : null;
}

/**
 * Convert integer paise to numeric value strictly for chart rendering coordinates (Lightweight Charts).
 */
export function paiseToChartNumber(value) {
  return Number(toBigIntPaise(value)) / 100;
}

/**
 * Compute BUY MARKET estimated block with 2% ceiling buffer using exact BigInt arithmetic.
 */
export function calcMarketBuyBlockPaise(quantity, lastPricePaise) {
  const qty = BigInt(Math.max(0, Math.floor(Number(quantity) || 0)));
  const price = toBigIntPaise(lastPricePaise);
  const base = qty * price;
  const buffer = base > 0n ? (base * 200n + 9999n) / 10000n : 0n;
  return base + buffer;
}

export function calcLimitBuyBlockPaise(quantity, limitPricePaise) {
  const qty = BigInt(Math.max(0, Math.floor(Number(quantity) || 0)));
  return qty * toBigIntPaise(limitPricePaise);
}

/**
 * Compute percentage change in basis points (integer) and return formatted string.
 */
export function formatChangePct(lastPricePaise, prevClosePaise) {
  const ltp = toBigIntPaise(lastPricePaise);
  const prev = toBigIntPaise(prevClosePaise);
  if (prev <= 0n) return '0.00%';
  const bps = ((ltp - prev) * 10000n) / prev;
  const negative = bps < 0n;
  const abs = negative ? -bps : bps;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : '+'}${whole}.${frac}%`;
}
