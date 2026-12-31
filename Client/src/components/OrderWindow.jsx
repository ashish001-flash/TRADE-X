import { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { X } from 'lucide-react';
import { modifyOrder, placeOrder, pushNotification } from '../store/tradingSlice';
import { fetchWallet } from '../store/userSlice';
import {
  calcLimitBuyBlockPaise,
  calcMarketBuyBlockPaise,
  formatINR,
  formatRupeePlain,
  rupeeInputToPaiseString,
} from '../utils/money';

export default function OrderWindow({
  symbol,
  defaultSide = 'BUY',
  existingOrder = null,
  onClose,
}) {
  const isModify = Boolean(existingOrder);
  const dispatch = useDispatch();
  const { prices } = useSelector((state) => state.market);
  const { wallet } = useSelector((state) => state.user);
  const { submitting } = useSelector((state) => state.trading);

  const activeSymbol = existingOrder ? existingOrder.symbol : symbol;
  const snap = prices[activeSymbol];
  const lastPricePaise = snap?.pricePaise ?? '0';

  const [side, setSide] = useState(existingOrder ? existingOrder.side : defaultSide);
  const [orderType, setOrderType] = useState(existingOrder ? existingOrder.orderType : 'MARKET');
  const [quantity, setQuantity] = useState(existingOrder ? String(existingOrder.quantity) : '1');
  const [limitRupees, setLimitRupees] = useState(
    existingOrder?.limitPricePaise
      ? formatRupeePlain(existingOrder.limitPricePaise)
      : formatRupeePlain(lastPricePaise)
  );
  const [error, setError] = useState('');

  const isBuy = side === 'BUY';
  const parsedQty = Number.parseInt(quantity, 10);
  const limitPaiseStr = orderType === 'LIMIT' ? rupeeInputToPaiseString(limitRupees) : null;

  const estimatedBlockPaise = useMemo(() => {
    if (!isBuy || !Number.isSafeInteger(parsedQty) || parsedQty <= 0) return 0n;
    if (orderType === 'LIMIT') {
      return limitPaiseStr ? calcLimitBuyBlockPaise(parsedQty, limitPaiseStr) : 0n;
    }
    return calcMarketBuyBlockPaise(parsedQty, lastPricePaise);
  }, [isBuy, parsedQty, orderType, limitPaiseStr, lastPricePaise]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!Number.isSafeInteger(parsedQty) || parsedQty <= 0) {
      setError('Quantity must be a positive whole number.');
      return;
    }
    if (orderType === 'LIMIT' && !limitPaiseStr) {
      setError('Enter a valid limit price (up to 2 decimal places).');
      return;
    }

    if (isModify) {
      const payload = {
        quantity: parsedQty,
        ...(orderType === 'LIMIT' ? { limitPricePaise: limitPaiseStr } : {}),
      };
      const res = await dispatch(modifyOrder({ id: existingOrder.id, payload }));
      if (res.meta.requestStatus === 'fulfilled') {
        dispatch(fetchWallet());
        dispatch(
          pushNotification({
            variant: 'info',
            title: 'Order modified',
            message: `${existingOrder.symbol} updated to ${parsedQty} qty.`,
          })
        );
        onClose();
      } else {
        setError(res.payload || 'Failed to modify order');
      }
      return;
    }

    const idempotencyKey =
      typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const payload = {
      symbol: activeSymbol,
      side,
      orderType,
      quantity: parsedQty,
      ...(orderType === 'LIMIT' ? { limitPricePaise: limitPaiseStr } : {}),
    };

    const res = await dispatch(placeOrder({ payload, idempotencyKey }));
    if (res.meta.requestStatus === 'fulfilled') {
      dispatch(fetchWallet());
      dispatch(
        pushNotification({
          variant: 'info',
          title: `${side} ${orderType} placed`,
          message: `${parsedQty} × ${activeSymbol} (${res.payload.status})`,
        })
      );
      onClose();
    } else {
      setError(res.payload || 'Failed to place order');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white w-full max-w-md rounded-xl shadow-2xl overflow-hidden border border-slate-200">
        <div className={`px-5 py-3.5 text-white flex justify-between items-center ${isBuy ? 'bg-blue-600' : 'bg-red-500'}`}>
          <div>
            <div className="font-semibold text-base">
              {isModify ? 'Modify Order' : side} {activeSymbol}
            </div>
            <div className="text-xs opacity-90">
              LTP {formatINR(lastPricePaise)} • Delivery only (CNC)
            </div>
          </div>
          <button type="button" onClick={onClose} className="hover:opacity-80" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded-md text-xs">
              {error}
            </div>
          )}

          {!isModify && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold border ${
                  isBuy ? 'bg-blue-50 border-blue-500 text-blue-700' : 'border-slate-200 text-slate-600'
                }`}
              >
                BUY
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold border ${
                  !isBuy ? 'bg-red-50 border-red-500 text-red-700' : 'border-slate-200 text-slate-600'
                }`}
              >
                SELL
              </button>
            </div>
          )}

          <div className="flex gap-2">
            {['MARKET', 'LIMIT'].map((t) => (
              <button
                key={t}
                type="button"
                disabled={isModify}
                onClick={() => setOrderType(t)}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold border disabled:opacity-60 ${
                  orderType === t
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Quantity</label>
              <input
                type="number"
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm outline-none focus:border-[#ff5722]"
                required
              />
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">
                {orderType === 'LIMIT' ? 'Limit Price (₹)' : 'Market Price (₹)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                disabled={orderType === 'MARKET'}
                value={orderType === 'MARKET' ? formatRupeePlain(lastPricePaise) : limitRupees}
                onChange={(e) => setLimitRupees(e.target.value)}
                className={`w-full border border-slate-300 rounded-md px-3 py-2 text-sm outline-none ${
                  orderType === 'MARKET' ? 'bg-slate-100 text-slate-500' : 'focus:border-[#ff5722]'
                }`}
              />
            </div>
          </div>

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1">
            {isBuy && (
              <div className="flex justify-between">
                <span className="text-slate-500">
                  Est. block {orderType === 'MARKET' ? '(incl. 2% buffer)' : '(limit)'}
                </span>
                <span className="font-semibold text-slate-900">
                  {formatINR(estimatedBlockPaise)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Available funds</span>
              <span className="font-medium text-slate-700">{formatINR(wallet.availablePaise)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`px-6 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 ${
                isBuy ? 'bg-blue-600 hover:bg-blue-700' : 'bg-red-500 hover:bg-red-600'
              }`}
            >
              {submitting ? 'Submitting...' : isModify ? 'Save Changes' : `Place ${side}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
