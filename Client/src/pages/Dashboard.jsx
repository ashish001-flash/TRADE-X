import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Briefcase, LayoutDashboard, LogOut, PieChart, Wallet } from 'lucide-react';
import {
  applyTicksBatch,
  fetchStocks,
  fetchWatchlists,
  setConnectionStatus,
} from '../store/marketSlice';
import {
  fetchLedger,
  fetchOrders,
  fetchPortfolio,
  pushNotification,
  upsertOrderFromWs,
} from '../store/tradingSlice';
import { fetchWallet, logoutUser } from '../store/userSlice';
import { TradeXWsClient } from '../services/wsClient';
import { formatINR } from '../utils/money';
import ChartWidget from '../components/ChartWidget';
import MarketWatch from '../components/MarketWatch';
import OrderWindow from '../components/OrderWindow';
import Portfolio from '../components/Portfolio';
import ToastContainer from '../components/ToastContainer';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Charts', icon: LayoutDashboard },
  { id: 'orders', label: 'Orders', icon: Briefcase },
  { id: 'holdings', label: 'Holdings', icon: PieChart },
  { id: 'positions', label: 'Positions', icon: PieChart },
  { id: 'funds', label: 'Funds', icon: Wallet },
];

export default function Dashboard() {
  const dispatch = useDispatch();
  const { user, wallet } = useSelector((state) => state.user);
  const { watchlists, selectedSymbol, connectionStatus } = useSelector((state) => state.market);
  const { holdings } = useSelector((state) => state.trading);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [orderModal, setOrderModal] = useState(null); // { symbol, side, existingOrder? }
  const wsRef = useRef(null);

  // Initial data load
  useEffect(() => {
    dispatch(fetchStocks(''));
    dispatch(fetchWatchlists());
    dispatch(fetchOrders());
    dispatch(fetchPortfolio());
    dispatch(fetchWallet());
    dispatch(fetchLedger());
  }, [dispatch]);

  // Connect WebSocket gateway with reconnect resubscribe + REST resync
  useEffect(() => {
    const client = new TradeXWsClient({
      onStatus: (status) => dispatch(setConnectionStatus(status)),
      onTicksBatch: (batch) => dispatch(applyTicksBatch(batch)),
      onOrderUpdate: ({ event, order }) => {
        dispatch(upsertOrderFromWs(order));
        dispatch(fetchWallet());
        dispatch(fetchPortfolio());
        dispatch(fetchLedger());
        const variant =
          event === 'EXECUTED'
            ? 'success'
            : event === 'REJECTED'
              ? 'error'
              : 'info';
        dispatch(
          pushNotification({
            variant,
            title: `Order ${order.status}`,
            message: `${order.side} ${order.quantity} ${order.symbol}${
              order.executedPricePaise ? ` @ ${formatINR(order.executedPricePaise)}` : ''
            }`,
          })
        );
      },
      onReconnect: () => {
        // Recover missed state after WS reconnect via REST
        dispatch(fetchOrders());
        dispatch(fetchWallet());
        dispatch(fetchPortfolio());
        dispatch(fetchLedger());
      },
    });
    wsRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      wsRef.current = null;
    };
  }, [dispatch]);

  // Keep WS subscriptions synced strictly to active watchlist + selected + held symbols
  const desiredSymbols = useMemo(() => {
    const set = new Set();
    if (selectedSymbol) set.add(selectedSymbol);
    for (const wl of watchlists) {
      for (const item of wl.items || []) set.add(item.symbol);
    }
    for (const h of holdings) {
      if (h.symbol) set.add(h.symbol);
    }
    return Array.from(set).sort();
  }, [selectedSymbol, watchlists, holdings]);

  useEffect(() => {
    if (wsRef.current) {
      wsRef.current.setSubscriptions(desiredSymbols);
    }
  }, [desiredSymbols]);

  const statusColor =
    connectionStatus === 'connected'
      ? 'bg-emerald-500'
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? 'bg-amber-400'
        : 'bg-red-500';

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-800 text-sm">
      <MarketWatch
        onOrderOpen={(side, symbol) => setOrderModal({ side, symbol })}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-6 h-full">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 h-full border-b-2 px-1 text-xs font-medium transition-colors ${
                  activeTab === item.id
                    ? 'border-[#ff5722] text-[#ff5722]'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <item.icon size={15} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="hidden sm:flex items-center gap-1.5 text-slate-600">
              <span className={`w-2 h-2 rounded-full ${statusColor}`} />
              <span className="capitalize">{connectionStatus}</span>
            </div>
            <div className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
              Avail: {formatINR(wallet.availablePaise)}
            </div>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-orange-100 text-[#e64a19] flex items-center justify-center font-bold text-xs">
                {(user?.fullName || user?.email || 'U').charAt(0).toUpperCase()}
              </div>
              <span className="hidden md:inline font-medium text-slate-700">
                {user?.fullName || user?.email}
              </span>
            </div>
            <button
              type="button"
              onClick={() => dispatch(logoutUser())}
              className="text-slate-500 hover:text-red-600 transition-colors"
              title="Logout"
            >
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4 flex flex-col">
          {activeTab === 'dashboard' ? (
            <ChartWidget
              onOrderOpen={(side, symbol) => setOrderModal({ side, symbol })}
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg shadow-xs p-5 flex-1">
              <Portfolio
                activeTab={activeTab}
                onModifyOrder={(order) =>
                  setOrderModal({
                    symbol: order.symbol,
                    side: order.side,
                    existingOrder: order,
                  })
                }
              />
            </div>
          )}
        </main>
      </div>

      {orderModal && (
        <OrderWindow
          symbol={orderModal.symbol}
          defaultSide={orderModal.side}
          existingOrder={orderModal.existingOrder || null}
          onClose={() => setOrderModal(null)}
        />
      )}

      <ToastContainer />
    </div>
  );
}
