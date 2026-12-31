import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { CandlestickSeries, createChart, HistogramSeries } from 'lightweight-charts';
import { fetchCandles, setTimeframe } from '../store/marketSlice';
import { formatChangePct, formatINR, paiseToChartNumber, toBigIntPaise } from '../utils/money';

const TIMEFRAMES = [
  { id: '1m', label: '1m', bucketSec: 60 },
  { id: '5m', label: '5m', bucketSec: 300 },
  { id: '1d', label: '1d', bucketSec: 86400 },
];

export default function ChartWidget({ onOrderOpen }) {
  const dispatch = useDispatch();
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const lastCandleRef = useRef(null);

  const { selectedSymbol, timeframe, candles, candlesLoading, prices, stocks } = useSelector(
    (state) => state.market
  );

  const stockInfo = stocks.find((s) => s.symbol === selectedSymbol);
  const liveSnap = selectedSymbol ? prices[selectedSymbol] : null;
  const ltpPaise = liveSnap?.pricePaise ?? stockInfo?.lastPricePaise ?? '0';
  const prevClosePaise = liveSnap?.prevClosePaise ?? stockInfo?.prevClosePaise ?? '0';
  const isPositive = toBigIntPaise(ltpPaise) >= toBigIntPaise(prevClosePaise);

  // Initialize TradingView Lightweight Charts v5 once
  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: 'solid', color: '#ffffff' },
        textColor: '#334155',
      },
      grid: {
        vertLines: { color: '#f1f5f9' },
        horzLines: { color: '#f1f5f9' },
      },
      rightPriceScale: {
        borderColor: '#e2e8f0',
      },
      timeScale: {
        borderColor: '#e2e8f0',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      color: '#cbd5e1',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const handleResize = () => {
      if (!containerRef.current) return;
      chart.applyOptions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(containerRef.current);
    handleResize();

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, []);

  // Fetch historical candles on symbol or timeframe change
  useEffect(() => {
    if (!selectedSymbol) return;
    dispatch(fetchCandles({ symbol: selectedSymbol, timeframe, limit: 250 }));
  }, [dispatch, selectedSymbol, timeframe]);

  // Apply historical candles to chart series
  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current) return;
    if (!candles || candles.length === 0) {
      candleSeriesRef.current.setData([]);
      volumeSeriesRef.current.setData([]);
      lastCandleRef.current = null;
      return;
    }

    const mappedCandles = candles.map((c) => ({
      time: c.time,
      open: paiseToChartNumber(c.openPaise),
      high: paiseToChartNumber(c.highPaise),
      low: paiseToChartNumber(c.lowPaise),
      close: paiseToChartNumber(c.closePaise),
    }));

    const mappedVolumes = candles.map((c) => {
      const up = toBigIntPaise(c.closePaise) >= toBigIntPaise(c.openPaise);
      return {
        time: c.time,
        value: Number(c.volume || 0),
        color: up ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
      };
    });

    candleSeriesRef.current.setData(mappedCandles);
    volumeSeriesRef.current.setData(mappedVolumes);
    lastCandleRef.current = { ...mappedCandles[mappedCandles.length - 1] };
    chartRef.current?.timeScale().fitContent();
  }, [candles]);

  // Apply live tick update to active candle bucket
  useEffect(() => {
    if (!candleSeriesRef.current || !liveSnap?.publishedAt || !selectedSymbol) return;
    const tf = TIMEFRAMES.find((t) => t.id === timeframe) || TIMEFRAMES[0];
    const bucket = Math.floor(liveSnap.publishedAt / 1000 / tf.bucketSec) * tf.bucketSec;
    const price = paiseToChartNumber(liveSnap.pricePaise);

    const prev = lastCandleRef.current;
    if (!prev || bucket > prev.time) {
      const next = { time: bucket, open: price, high: price, low: price, close: price };
      lastCandleRef.current = next;
      candleSeriesRef.current.update(next);
    } else if (bucket === prev.time) {
      const updated = {
        time: prev.time,
        open: prev.open,
        high: Math.max(prev.high, price),
        low: Math.min(prev.low, price),
        close: price,
      };
      lastCandleRef.current = updated;
      candleSeriesRef.current.update(updated);
    }
  }, [liveSnap?.publishedAt, liveSnap?.pricePaise, selectedSymbol, timeframe]);

  return (
    <div className="flex-1 flex flex-col bg-white border border-slate-200 rounded-lg shadow-xs overflow-hidden min-h-[420px]">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {selectedSymbol || 'Select a symbol'}
              </h2>
              {stockInfo && (
                <span className="text-xs text-slate-400">{stockInfo.name}</span>
              )}
            </div>
            {selectedSymbol && (
              <div className="flex items-center gap-2 mt-0.5 text-xs">
                <span className={`font-semibold ${isPositive ? 'text-emerald-700' : 'text-red-600'}`}>
                  {formatINR(ltpPaise)}
                </span>
                <span className={isPositive ? 'text-emerald-600' : 'text-red-500'}>
                  {formatChangePct(ltpPaise, prevClosePaise)}
                </span>
                {candlesLoading && <span className="text-slate-400">Loading chart...</span>}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center bg-slate-100 rounded-md p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => dispatch(setTimeframe(tf.id))}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  timeframe === tf.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {selectedSymbol && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOrderOpen('BUY', selectedSymbol)}
                className="px-3.5 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                BUY
              </button>
              <button
                type="button"
                onClick={() => onOrderOpen('SELL', selectedSymbol)}
                className="px-3.5 py-1.5 rounded bg-red-500 hover:bg-red-600 text-white text-xs font-semibold"
              >
                SELL
              </button>
            </div>
          )}
        </div>
      </div>

      <div ref={containerRef} className="flex-1 w-full min-h-[340px]" />
    </div>
  );
}
