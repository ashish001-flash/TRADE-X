import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { dismissNotification } from '../store/tradingSlice';

function ToastItem({ notification }) {
  const dispatch = useDispatch();

  useEffect(() => {
    const timer = setTimeout(() => {
      dispatch(dismissNotification(notification.id));
    }, 5000);
    return () => clearTimeout(timer);
  }, [dispatch, notification.id]);

  const variant = notification.variant || 'info';
  const Icon =
    variant === 'success' ? CheckCircle2 : variant === 'error' ? XCircle : Info;
  const styles =
    variant === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : variant === 'error'
        ? 'border-red-200 bg-red-50 text-red-900'
        : 'border-slate-200 bg-white text-slate-900';

  return (
    <div className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-md w-80 ${styles}`}>
      <Icon size={16} className="mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold">{notification.title}</div>
        {notification.message && (
          <div className="text-xs opacity-85 mt-0.5 break-words">{notification.message}</div>
        )}
      </div>
      <button
        type="button"
        onClick={() => dispatch(dismissNotification(notification.id))}
        className="opacity-60 hover:opacity-100"
        aria-label="Dismiss notification"
      >
        <X size={14} />
      </button>
    </div>
  );
}

export default function ToastContainer() {
  const notifications = useSelector((state) => state.trading.notifications);
  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
      {notifications.map((n) => (
        <ToastItem key={n.id} notification={n} />
      ))}
    </div>
  );
}
