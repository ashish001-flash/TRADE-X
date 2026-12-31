import { Link } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BookOpen,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';

const FEATURES = [
  {
    icon: Activity,
    title: 'Real-Time Tick Stream',
    body: 'Sub-second WebSocket market feed across 50 simulated NSE equities via Redis Pub/Sub and horizontally scalable gateways.',
  },
  {
    icon: BarChart3,
    title: 'Candlestick Charts',
    body: 'Interactive TradingView Lightweight Charts with seeded 1m, 5m, and 1d OHLCV history and live candle updates.',
  },
  {
    icon: ShieldCheck,
    title: 'Atomic Execution Engine',
    body: 'Optimistic concurrency, idempotency keys, row-locked order settlement, and immutable double-entry ledger entries.',
  },
  {
    icon: Wallet,
    title: '₹1,00,000 Virtual Capital',
    body: 'Every new account starts with ₹1,00,000.00 in virtual paise—practice delivery trading with zero real money risk.',
  },
  {
    icon: TrendingUp,
    title: 'Market & Limit Orders',
    body: 'Place, modify, and cancel open orders with automatic funds/share blocking, 2% market buffer, and instant WS alerts.',
  },
  {
    icon: BookOpen,
    title: 'Holdings, Positions & P&L',
    body: 'Track integer-paise average cost, realised and unrealised P&L, today’s intraday positions, and full audit ledger.',
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-slate-800 flex flex-col">
      <header className="border-b border-slate-200 bg-white/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#ff5722] flex items-center justify-center text-white font-bold text-sm">
              TX
            </div>
            <span className="text-xl font-bold tracking-tight text-slate-900">TradeX</span>
          </Link>

          <nav className="flex items-center gap-4">
            <Link
              to="/login"
              className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              Log in
            </Link>
            <Link
              to="/register"
              className="px-4 py-2 rounded-md bg-[#ff5722] hover:bg-[#e64a19] text-white text-sm font-semibold shadow-sm transition-colors"
            >
              Start Paper Trading
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-6 pt-20 pb-16 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-50 text-[#e64a19] border border-orange-200 text-xs font-medium mb-6">
            Simulated Market Data • Virtual Money Only
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 max-w-3xl mx-auto leading-tight">
            Practice Indian equities in real time, engineered like a real exchange.
          </h1>
          <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-2xl mx-auto">
            TradeX gives you ₹1,00,000 in virtual funds, 50 live-simulated NSE symbols, interactive
            candlestick charts, and instant order execution with strict double-entry ledger integrity.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              to="/register"
              className="px-6 py-3 rounded-lg bg-[#ff5722] hover:bg-[#e64a19] text-white font-semibold text-sm shadow-sm transition-colors"
            >
              Create Free Account
            </Link>
            <Link
              to="/login"
              className="px-6 py-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm transition-colors"
            >
              Sign In
            </Link>
          </div>
        </section>

        <section className="bg-slate-50 border-y border-slate-200 py-16">
          <div className="max-w-6xl mx-auto px-6">
            <h2 className="text-2xl font-bold text-slate-900 text-center mb-10">
              Built for correctness and low-latency delivery
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {FEATURES.map((f) => (
                <div
                  key={f.title}
                  className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs"
                >
                  <div className="w-10 h-10 rounded-lg bg-orange-50 text-[#ff5722] flex items-center justify-center mb-4">
                    <f.icon size={20} />
                  </div>
                  <h3 className="font-semibold text-slate-900 mb-1.5">{f.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>TradeX Paper Trading Platform — Virtual money & simulated prices only.</span>
          <span>No real broker, exchange, or payment integration.</span>
        </div>
      </footer>
    </div>
  );
}
