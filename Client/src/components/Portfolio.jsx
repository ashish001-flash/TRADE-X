import { useDispatch, useSelector } from 'react-redux';
import { cancelOrder, fetchPortfolio, pushNotification } from '../store/tradingSlice';
import { fetchWallet } from '../store/userSlice';
import { formatINR, toBigIntPaise } from '../utils/money';

export default function Portfolio({ activeTab, onModifyOrder }) {
  const dispatch = useDispatch();
  const { orders, holdings, positions, summary, ledger } = useSelector((state) => state.trading);
  const { wallet } = useSelector((state) => state.user);
  const { prices } = useSelector((state) => state.market);

  const handleCancel = async (order) => {
    const res = await dispatch(cancelOrder(order.id));
    if (res.meta.requestStatus === 'fulfilled') {
      dispatch(fetchWallet());
      dispatch(fetchPortfolio());
      dispatch(
        pushNotification({
          variant: 'info',
          title: 'Order cancelled',
          message: `${order.symbol} (${order.quantity} qty) cancelled and funds/shares released.`,
        })
      );
    } else {
      dispatch(
        pushNotification({
          variant: 'error',
          title: 'Cancel failed',
          message: res.payload || 'Could not cancel order',
        })
      );
    }
  };

  if (activeTab === 'holdings') {
    let liveCurrent = 0n;
    let liveUnrealised = 0n;
    const invested = toBigIntPaise(summary.totalInvestedPaise);

    const rows = holdings.map((h) => {
      const liveLtp = prices[h.symbol]?.pricePaise ?? h.lastPricePaise;
      const curVal = toBigIntPaise(liveLtp) * BigInt(h.quantity);
      const unrealised = (toBigIntPaise(liveLtp) - toBigIntPaise(h.avgPricePaise)) * BigInt(h.quantity);
      liveCurrent += curVal;
      liveUnrealised += unrealised;
      return { ...h, liveLtp, curVal, unrealised };
    });

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Invested" value={formatINR(invested)} />
          <StatCard label="Current Value" value={formatINR(liveCurrent)} />
          <StatCard
            label="Unrealised P&L"
            value={formatINR(liveUnrealised, { showSign: true })}
            tone={liveUnrealised >= 0n ? 'positive' : 'negative'}
          />
          <StatCard
            label="Realised P&L"
            value={formatINR(summary.realisedPnlPaise, { showSign: true })}
            tone={toBigIntPaise(summary.realisedPnlPaise) >= 0n ? 'positive' : 'negative'}
          />
        </div>

        {rows.length === 0 ? (
          <EmptyState text="You don't hold any stocks yet. Place a BUY order to get started." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Symbol</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qty (Avail)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg. Price</th>
                  <th className="py-2.5 px-3 font-medium text-right">LTP</th>
                  <th className="py-2.5 px-3 font-medium text-right">Cur. Value</th>
                  <th className="py-2.5 px-3 font-medium text-right">Unrealised P&L</th>
                  <th className="py-2.5 px-3 font-medium text-right">Realised P&L</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((h) => (
                  <tr key={h.symbol} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{h.symbol}</td>
                    <td className="py-2.5 px-3 text-right text-slate-700">
                      {h.quantity}{' '}
                      <span className="text-slate-400">({h.availableQuantity})</span>
                    </td>
                    <td className="py-2.5 px-3 text-right">{formatINR(h.avgPricePaise)}</td>
                    <td className="py-2.5 px-3 text-right font-medium">{formatINR(h.liveLtp)}</td>
                    <td className="py-2.5 px-3 text-right">{formatINR(h.curVal)}</td>
                    <td
                      className={`py-2.5 px-3 text-right font-semibold ${
                        h.unrealised >= 0n ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {formatINR(h.unrealised, { showSign: true })}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-medium ${
                        toBigIntPaise(h.realisedPnlPaise) >= 0n ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {formatINR(h.realisedPnlPaise, { showSign: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'positions') {
    return positions.length === 0 ? (
      <EmptyState text="No trades executed today yet." />
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-3 font-medium">Symbol</th>
              <th className="py-2.5 px-3 font-medium text-right">Buy Qty</th>
              <th className="py-2.5 px-3 font-medium text-right">Sell Qty</th>
              <th className="py-2.5 px-3 font-medium text-right">Net Qty</th>
              <th className="py-2.5 px-3 font-medium text-right">Avg. Buy</th>
              <th className="py-2.5 px-3 font-medium text-right">LTP</th>
              <th className="py-2.5 px-3 font-medium text-right">Total P&L</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => {
              const pnl = toBigIntPaise(p.totalPnlPaise);
              return (
                <tr key={p.symbol} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-semibold text-slate-800">{p.symbol}</td>
                  <td className="py-2.5 px-3 text-right">{p.buyQuantity}</td>
                  <td className="py-2.5 px-3 text-right">{p.sellQuantity}</td>
                  <td className="py-2.5 px-3 text-right font-medium">{p.netQuantity}</td>
                  <td className="py-2.5 px-3 text-right">{formatINR(p.avgBuyPricePaise)}</td>
                  <td className="py-2.5 px-3 text-right">
                    {formatINR(prices[p.symbol]?.pricePaise ?? p.lastPricePaise)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-semibold ${
                      pnl >= 0n ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {formatINR(pnl, { showSign: true })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  if (activeTab === 'orders') {
    return orders.length === 0 ? (
      <EmptyState text="No orders placed yet." />
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr>
              <th className="py-2.5 px-3 font-medium">Time</th>
              <th className="py-2.5 px-3 font-medium">Side</th>
              <th className="py-2.5 px-3 font-medium">Type</th>
              <th className="py-2.5 px-3 font-medium">Symbol</th>
              <th className="py-2.5 px-3 font-medium text-right">Qty</th>
              <th className="py-2.5 px-3 font-medium text-right">Price</th>
              <th className="py-2.5 px-3 font-medium">Status</th>
              <th className="py-2.5 px-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => {
              const isOpen = o.status === 'OPEN';
              const pricePaise = o.executedPricePaise ?? o.limitPricePaise;
              const badge =
                o.status === 'EXECUTED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : o.status === 'OPEN'
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : o.status === 'REJECTED'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200';
              return (
                <tr key={o.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                    {new Date(o.createdAt).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold text-[10px] ${
                        o.side === 'BUY' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {o.side}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{o.orderType}</td>
                  <td className="py-2.5 px-3 font-semibold text-slate-800">{o.symbol}</td>
                  <td className="py-2.5 px-3 text-right">{o.quantity}</td>
                  <td className="py-2.5 px-3 text-right">
                    {pricePaise ? formatINR(pricePaise) : 'MARKET'}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge}`}>
                      {o.status}
                    </span>
                    {o.rejectionReason && (
                      <div className="text-[10px] text-red-500 mt-0.5">{o.rejectionReason}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                    {isOpen ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onModifyOrder(o)}
                          className="px-2 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 text-[11px]"
                        >
                          Modify
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancel(o)}
                          className="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 text-[11px]"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  // Funds & Ledger tab
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Available Funds" value={formatINR(wallet.availablePaise)} tone="accent" />
        <StatCard label="Blocked Funds" value={formatINR(wallet.blockedPaise)} />
        <StatCard label="Total Balance" value={formatINR(wallet.totalPaise)} />
      </div>

      <div>
        <h3 className="text-sm font-semibold text-slate-800 mb-2">Immutable Ledger History</h3>
        {ledger.length === 0 ? (
          <EmptyState text="No ledger entries yet." />
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-medium">Time</th>
                  <th className="py-2 px-3 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium">Description</th>
                  <th className="py-2 px-3 font-medium text-right">Δ Available</th>
                  <th className="py-2 px-3 font-medium text-right">Δ Blocked</th>
                  <th className="py-2 px-3 font-medium text-right">After Available</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-700">{e.entryType}</td>
                    <td className="py-2 px-3 text-slate-600">{e.description}</td>
                    <td className="py-2 px-3 text-right font-medium">
                      {formatINR(e.deltaAvailablePaise, { showSign: true })}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-600">
                      {formatINR(e.deltaBlockedPaise, { showSign: true })}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-800">
                      {formatINR(e.balanceAfterAvailablePaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, tone = 'default' }) {
  const color =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'negative'
        ? 'text-red-600'
        : tone === 'accent'
          ? 'text-blue-600'
          : 'text-slate-900';

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
      <div className="text-[11px] text-slate-500 uppercase tracking-wide">{label}</div>
      <div className={`text-xl font-bold mt-1 ${color}`}>{value}</div>
    </div>
  );
}

function EmptyState({ text }) {
  return (
    <div className="py-12 text-center text-sm text-slate-400">{text}</div>
  );
}
