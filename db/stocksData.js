/**
 * 50 seeded NSE equities (NIFTY 50 style list) with simulated base prices in integer paise.
 * 1 INR = 100 paise.
 */
export const SEED_STOCKS = [
  { symbol: 'RELIANCE', name: 'Reliance Industries Ltd', sector: 'Energy', basePricePaise: 295420 },
  { symbol: 'TCS', name: 'Tata Consultancy Services Ltd', sector: 'IT', basePricePaise: 394850 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank Ltd', sector: 'Banking', basePricePaise: 164210 },
  { symbol: 'INFY', name: 'Infosys Ltd', sector: 'IT', basePricePaise: 158475 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Ltd', sector: 'Banking', basePricePaise: 118940 },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever Ltd', sector: 'FMCG', basePricePaise: 241230 },
  { symbol: 'ITC', name: 'ITC Ltd', sector: 'FMCG', basePricePaise: 46850 },
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'Banking', basePricePaise: 82460 },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd', sector: 'Telecom', basePricePaise: 148920 },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd', sector: 'Banking', basePricePaise: 179380 },
  { symbol: 'LT', name: 'Larsen & Toubro Ltd', sector: 'Infrastructure', basePricePaise: 356410 },
  { symbol: 'AXISBANK', name: 'Axis Bank Ltd', sector: 'Banking', basePricePaise: 116520 },
  { symbol: 'ASIANPAINT', name: 'Asian Paints Ltd', sector: 'Consumer', basePricePaise: 289650 },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India Ltd', sector: 'Auto', basePricePaise: 1245000 },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries', sector: 'Pharma', basePricePaise: 172340 },
  { symbol: 'TITAN', name: 'Titan Company Ltd', sector: 'Consumer', basePricePaise: 342890 },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd', sector: 'NBFC', basePricePaise: 712460 },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement Ltd', sector: 'Cement', basePricePaise: 1123500 },
  { symbol: 'WIPRO', name: 'Wipro Ltd', sector: 'IT', basePricePaise: 51840 },
  { symbol: 'HCLTECH', name: 'HCL Technologies Ltd', sector: 'IT', basePricePaise: 168920 },
  { symbol: 'NESTLEIND', name: 'Nestle India Ltd', sector: 'FMCG', basePricePaise: 251480 },
  { symbol: 'ONGC', name: 'Oil & Natural Gas Corp Ltd', sector: 'Energy', basePricePaise: 28910 },
  { symbol: 'NTPC', name: 'NTPC Ltd', sector: 'Power', basePricePaise: 38420 },
  { symbol: 'POWERGRID', name: 'Power Grid Corp of India', sector: 'Power', basePricePaise: 32670 },
  { symbol: 'TATAMOTORS', name: 'Tata Motors Ltd', sector: 'Auto', basePricePaise: 96580 },
  { symbol: 'M&M', name: 'Mahindra & Mahindra Ltd', sector: 'Auto', basePricePaise: 284560 },
  { symbol: 'TATASTEEL', name: 'Tata Steel Ltd', sector: 'Metals', basePricePaise: 16485 },
  { symbol: 'JSWSTEEL', name: 'JSW Steel Ltd', sector: 'Metals', basePricePaise: 91240 },
  { symbol: 'HINDALCO', name: 'Hindalco Industries Ltd', sector: 'Metals', basePricePaise: 66890 },
  { symbol: 'COALINDIA', name: 'Coal India Ltd', sector: 'Energy', basePricePaise: 47230 },
  { symbol: 'ADANIENT', name: 'Adani Enterprises Ltd', sector: 'Conglomerate', basePricePaise: 312450 },
  { symbol: 'ADANIPORTS', name: 'Adani Ports & SEZ Ltd', sector: 'Infrastructure', basePricePaise: 141890 },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv Ltd', sector: 'NBFC', basePricePaise: 162450 },
  { symbol: 'BAJAJ-AUTO', name: 'Bajaj Auto Ltd', sector: 'Auto', basePricePaise: 948500 },
  { symbol: 'DRREDDY', name: "Dr. Reddy's Laboratories Ltd", sector: 'Pharma', basePricePaise: 678920 },
  { symbol: 'CIPLA', name: 'Cipla Ltd', sector: 'Pharma', basePricePaise: 152840 },
  { symbol: 'DIVISLAB', name: "Divi's Laboratories Ltd", sector: 'Pharma', basePricePaise: 486530 },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals Enterprise', sector: 'Healthcare', basePricePaise: 654320 },
  { symbol: 'BRITANNIA', name: 'Britannia Industries Ltd', sector: 'FMCG', basePricePaise: 548910 },
  { symbol: 'EICHERMOT', name: 'Eicher Motors Ltd', sector: 'Auto', basePricePaise: 478620 },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp Ltd', sector: 'Auto', basePricePaise: 512340 },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank Ltd', sector: 'Banking', basePricePaise: 142860 },
  { symbol: 'GRASIM', name: 'Grasim Industries Ltd', sector: 'Cement', basePricePaise: 256410 },
  { symbol: 'TECHM', name: 'Tech Mahindra Ltd', sector: 'IT', basePricePaise: 154820 },
  { symbol: 'BPCL', name: 'Bharat Petroleum Corp Ltd', sector: 'Energy', basePricePaise: 31840 },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Products Ltd', sector: 'FMCG', basePricePaise: 112460 },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance Co Ltd', sector: 'Insurance', basePricePaise: 164890 },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance Co Ltd', sector: 'Insurance', basePricePaise: 64820 },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance Ltd', sector: 'NBFC', basePricePaise: 298450 },
  { symbol: 'BEL', name: 'Bharat Electronics Ltd', sector: 'Defence', basePricePaise: 29680 },
];

/**
 * Deterministic PRNG (Mulberry32) so seeded history is reproducible.
 */
function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSymbol(symbol) {
  let h = 2166136261;
  for (let i = 0; i < symbol.length; i += 1) {
    h ^= symbol.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function floorToBucket(epochMs, bucketSeconds) {
  const sec = Math.floor(epochMs / 1000);
  return Math.floor(sec / bucketSeconds) * bucketSeconds * 1000;
}

/**
 * Generate integer-paise OHLCV candles for a single stock across 1m, 5m, and 1d timeframes.
 * Uses integer bps moves rounded to tick size (5 paise) — zero floating-point money drift.
 */
export function generateSeedCandles(stock, nowMs = Date.now()) {
  const tickPaise = 5;
  const rng = createRng(hashSymbol(stock.symbol));
  const candles = [];

  const roundToTick = (paise) => {
    const rounded = Math.round(paise / tickPaise) * tickPaise;
    return Math.max(tickPaise, rounded);
  };

  const buildSeries = (timeframe, bucketSeconds, count, maxMoveBps, baseVolume) => {
    const latestBucket = floorToBucket(nowMs, bucketSeconds);
    const minPrice = Math.max(tickPaise, Math.floor((stock.basePricePaise * 70) / 100));
    const maxPrice = Math.floor((stock.basePricePaise * 130) / 100);
    let price = stock.basePricePaise;
    const series = [];

    for (let i = count - 1; i >= 0; i -= 1) {
      const bucketTime = new Date(latestBucket - i * bucketSeconds * 1000);
      const open = price;
      const moveBps = Math.floor((rng() * 2 - 1) * maxMoveBps);
      const rawClose = open + Math.trunc((open * moveBps) / 10_000);
      const close = Math.min(maxPrice, Math.max(minPrice, roundToTick(rawClose)));

      const wickUpBps = Math.floor(rng() * (maxMoveBps / 2 + 10));
      const wickDownBps = Math.floor(rng() * (maxMoveBps / 2 + 10));
      const bodyHigh = Math.max(open, close);
      const bodyLow = Math.min(open, close);
      const high = Math.max(bodyHigh, roundToTick(bodyHigh + Math.trunc((bodyHigh * wickUpBps) / 10_000)));
      const low = Math.max(tickPaise, Math.min(bodyLow, roundToTick(bodyLow - Math.trunc((bodyLow * wickDownBps) / 10_000))));
      const volume = Math.max(100, Math.floor(baseVolume * (0.5 + rng())));

      series.push({
        symbol: stock.symbol,
        timeframe,
        bucketTime,
        openPaise: open,
        highPaise: high,
        lowPaise: low,
        closePaise: close,
        volume,
      });
      price = close;
    }
    return series;
  };

  const daily = buildSeries('1d', 86400, 90, 220, 450_000);
  const fiveMin = buildSeries('5m', 300, 120, 60, 18_000);
  const oneMin = buildSeries('1m', 60, 180, 30, 4_000);

  candles.push(...daily, ...fiveMin, ...oneMin);

  const latest = oneMin[oneMin.length - 1];
  const prevDay = daily.length >= 2 ? daily[daily.length - 2] : daily[0];
  const dayOpen = oneMin[0].openPaise;
  let dayHigh = latest.highPaise;
  let dayLow = latest.lowPaise;
  let dayVolume = 0;
  for (const c of oneMin) {
    if (c.highPaise > dayHigh) dayHigh = c.highPaise;
    if (c.lowPaise < dayLow) dayLow = c.lowPaise;
    dayVolume += c.volume;
  }

  return {
    candles,
    snapshot: {
      lastPricePaise: latest.closePaise,
      prevClosePaise: prevDay.closePaise,
      dayOpenPaise: dayOpen,
      dayHighPaise: Math.max(dayHigh, latest.closePaise, dayOpen),
      dayLowPaise: Math.min(dayLow, latest.closePaise, dayOpen),
      dayVolume,
    },
  };
}
