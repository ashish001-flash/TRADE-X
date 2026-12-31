import { useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import {
  addWatchlistItem,
  createWatchlist,
  deleteWatchlist,
  removeWatchlistItem,
  renameWatchlist,
  selectSymbol,
  setActiveWatchlist,
} from '../store/marketSlice';
import { formatChangePct, formatRupeePlain, toBigIntPaise } from '../utils/money';

export default function MarketWatch({ onOrderOpen }) {
  const dispatch = useDispatch();
  const { stocks, prices, watchlists, activeWatchlistId, selectedSymbol } = useSelector(
    (state) => state.market
  );

  const [query, setQuery] = useState('');
  const [hoveredSymbol, setHoveredSymbol] = useState(null);
  const [showNewWl, setShowNewWl] = useState(false);
  const [newWlName, setNewWlName] = useState('');
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');

  const activeWatchlist = useMemo(
    () => watchlists.find((w) => w.id === activeWatchlistId) || watchlists[0] || null,
    [watchlists, activeWatchlistId]
  );

  const activeSymbolSet = useMemo(
    () => new Set((activeWatchlist?.items || []).map((i) => i.symbol)),
    [activeWatchlist]
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return stocks
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.sector.toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [query, stocks]);

  const displayedItems = activeWatchlist?.items || [];

  const handleCreateWatchlist = async (e) => {
    e.preventDefault();
    const trimmed = newWlName.trim();
    if (!trimmed) return;
    await dispatch(createWatchlist(trimmed));
    setNewWlName('');
    setShowNewWl(false);
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    const trimmed = renameText.trim();
    if (!trimmed || !renamingId) return;
    await dispatch(renameWatchlist({ id: renamingId, name: trimmed }));
    setRenamingId(null);
    setRenameText('');
  };

  return (
    <div className="w-[330px] bg-white border-r border-slate-200 flex flex-col shrink-0">
      <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
        <span className="text-lg font-bold tracking-tight text-[#ff5722]">TradeX</span>
        <span className="text-[11px] font-medium text-slate-400 uppercase">NSE Simulated</span>
      </div>

      {/* Search bar */}
      <div className="px-3 py-2 border-b border-slate-100 relative">
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-200 focus-within:border-[#ff5722]">
          <Search size={14} className="text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search eg: RELIANCE, TCS, IT"
            className="w-full text-xs outline-none bg-transparent text-slate-800"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-slate-400 hover:text-slate-600"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Watchlist Tabs */}
      {!query && (
        <div className="px-2 py-1.5 border-b border-slate-100 flex items-center gap-1 overflow-x-auto bg-slate-50/70">
          {watchlists.map((wl) => (
            <button
              key={wl.id}
              type="button"
              onClick={() => dispatch(setActiveWatchlist(wl.id))}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                activeWatchlist?.id === wl.id
                  ? 'bg-white text-[#ff5722] border border-slate-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {wl.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowNewWl((v) => !v)}
            className="p-1 rounded text-slate-500 hover:text-[#ff5722] hover:bg-white"
            title="New watchlist"
          >
            <Plus size={13} />
          </button>
          {activeWatchlist && (
            <>
              <button
                type="button"
                onClick={() => {
                  setRenamingId(activeWatchlist.id);
                  setRenameText(activeWatchlist.name);
                }}
                className="p-1 rounded text-slate-400 hover:text-slate-700"
                title="Rename watchlist"
              >
                <Edit2 size={12} />
              </button>
              {watchlists.length > 1 && (
                <button
                  type="button"
                  onClick={() => dispatch(deleteWatchlist(activeWatchlist.id))}
                  className="p-1 rounded text-slate-400 hover:text-red-600"
                  title="Delete watchlist"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {showNewWl && (
        <form onSubmit={handleCreateWatchlist} className="px-3 py-2 border-b border-slate-100 flex gap-1.5 bg-orange-50/50">
          <input
            type="text"
            value={newWlName}
            onChange={(e) => setNewWlName(e.target.value)}
            placeholder="Watchlist name"
            className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded bg-white outline-none"
            autoFocus
          />
          <button type="submit" className="px-2.5 py-1 text-xs bg-[#ff5722] text-white rounded font-medium">
            Add
          </button>
        </form>
      )}

      {renamingId && (
        <form onSubmit={handleRenameSubmit} className="px-3 py-2 border-b border-slate-100 flex gap-1.5 bg-slate-50">
          <input
            type="text"
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded bg-white outline-none"
            autoFocus
          />
          <button type="submit" className="px-2 py-1 text-xs bg-slate-800 text-white rounded">
            Save
          </button>
          <button
            type="button"
            onClick={() => setRenamingId(null)}
            className="px-2 py-1 text-xs border border-slate-300 rounded"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Stock List / Search Results */}
      <div className="flex-1 overflow-y-auto">
        {query ? (
          searchResults.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">No matching NSE symbols</div>
          ) : (
            searchResults.map((s) => {
              const snap = prices[s.symbol];
              const ltp = snap?.pricePaise ?? s.lastPricePaise;
              const inList = activeSymbolSet.has(s.symbol);
              return (
                <div
                  key={s.symbol}
                  onClick={() => {
                    dispatch(selectSymbol(s.symbol));
                    setQuery('');
                  }}
                  className="flex items-center justify-between px-3 py-2.5 border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs font-semibold text-slate-800">{s.symbol}</div>
                    <div className="text-[11px] text-slate-400 truncate">{s.name}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium text-slate-700">{formatRupeePlain(ltp)}</span>
                    {activeWatchlist && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (inList) {
                            dispatch(removeWatchlistItem({ watchlistId: activeWatchlist.id, symbol: s.symbol }));
                          } else {
                            dispatch(addWatchlistItem({ watchlistId: activeWatchlist.id, symbol: s.symbol }));
                          }
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                          inList
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-[#ff5722] hover:text-[#ff5722]'
                        }`}
                      >
                        {inList ? 'Added' : '+ Add'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )
        ) : displayedItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Search above to add NSE symbols to <strong>{activeWatchlist?.name || 'your watchlist'}</strong>.
          </div>
        ) : (
          displayedItems.map((item) => {
            const snap = prices[item.symbol];
            const ltp = snap?.pricePaise ?? item.lastPricePaise;
            const prev = snap?.prevClosePaise ?? item.prevClosePaise;
            const isPositive = toBigIntPaise(ltp) >= toBigIntPaise(prev);
            const isSelected = selectedSymbol === item.symbol;
            const isHovered = hoveredSymbol === item.symbol;

            return (
              <div
                key={item.symbol}
                onMouseEnter={() => setHoveredSymbol(item.symbol)}
                onMouseLeave={() => setHoveredSymbol(null)}
                onClick={() => dispatch(selectSymbol(item.symbol))}
                className={`flex items-center justify-between px-3 py-2.5 border-b border-slate-100 cursor-pointer transition-colors ${
                  isSelected ? 'bg-orange-50/40 border-l-2 border-l-[#ff5722]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className={`text-xs font-semibold ${isPositive ? 'text-emerald-700' : 'text-red-600'}`}>
                    {item.symbol}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{item.sector}</div>
                </div>

                {isHovered ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatch(selectSymbol(item.symbol));
                        onOrderOpen('BUY', item.symbol);
                      }}
                      className="w-7 h-6 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                      title="Buy"
                    >
                      B
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatch(selectSymbol(item.symbol));
                        onOrderOpen('SELL', item.symbol);
                      }}
                      className="w-7 h-6 rounded bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold"
                      title="Sell"
                    >
                      S
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        dispatch(
                          removeWatchlistItem({ watchlistId: activeWatchlist.id, symbol: item.symbol })
                        );
                      }}
                      className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
                      title="Remove from watchlist"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ) : (
                  <div className="text-right shrink-0">
                    <div className={`text-xs font-semibold ${isPositive ? 'text-emerald-700' : 'text-red-600'}`}>
                      {formatRupeePlain(ltp)}
                    </div>
                    <div className="text-[11px] text-slate-500">{formatChangePct(ltp, prev)}</div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
