import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import api, { extractApiError } from '../services/api';

export const fetchStocks = createAsyncThunk('market/fetchStocks', async (q = '', { rejectWithValue }) => {
  try {
    const res = await api.get('/stocks', { params: { q, limit: 50 } });
    return res.data.stocks;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to load stocks'));
  }
});

export const fetchCandles = createAsyncThunk(
  'market/fetchCandles',
  async ({ symbol, timeframe = '1m', limit = 250 }, { rejectWithValue }) => {
    try {
      const res = await api.get(`/stocks/${encodeURIComponent(symbol)}/candles`, {
        params: { timeframe, limit },
      });
      return res.data;
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to load candles'));
    }
  }
);

export const fetchWatchlists = createAsyncThunk('market/fetchWatchlists', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/watchlists');
    return res.data.watchlists;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to load watchlists'));
  }
});

export const createWatchlist = createAsyncThunk('market/createWatchlist', async (name, { rejectWithValue }) => {
  try {
    const res = await api.post('/watchlists', { name });
    return res.data.watchlist;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to create watchlist'));
  }
});

export const renameWatchlist = createAsyncThunk(
  'market/renameWatchlist',
  async ({ id, name }, { rejectWithValue }) => {
    try {
      const res = await api.patch(`/watchlists/${id}`, { name });
      return res.data.watchlist;
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to rename watchlist'));
    }
  }
);

export const deleteWatchlist = createAsyncThunk('market/deleteWatchlist', async (id, { rejectWithValue }) => {
  try {
    await api.delete(`/watchlists/${id}`);
    return id;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to delete watchlist'));
  }
});

export const addWatchlistItem = createAsyncThunk(
  'market/addWatchlistItem',
  async ({ watchlistId, symbol }, { rejectWithValue }) => {
    try {
      const res = await api.post(`/watchlists/${watchlistId}/items`, { symbol });
      return { watchlistId, item: res.data.item };
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to add symbol'));
    }
  }
);

export const removeWatchlistItem = createAsyncThunk(
  'market/removeWatchlistItem',
  async ({ watchlistId, symbol }, { rejectWithValue }) => {
    try {
      await api.delete(`/watchlists/${watchlistId}/items/${encodeURIComponent(symbol)}`);
      return { watchlistId, symbol };
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to remove symbol'));
    }
  }
);

const initialState = {
  stocks: [],
  prices: {}, // symbol -> live snapshot { pricePaise, prevClosePaise, openPaise, highPaise, lowPaise, volume, publishedAt }
  watchlists: [],
  activeWatchlistId: null,
  selectedSymbol: null,
  timeframe: '1m',
  candles: [],
  candlesLoading: false,
  connectionStatus: 'disconnected',
  error: null,
};

const marketSlice = createSlice({
  name: 'market',
  initialState,
  reducers: {
    selectSymbol(state, action) {
      state.selectedSymbol = action.payload;
    },
    setTimeframe(state, action) {
      state.timeframe = action.payload;
    },
    setActiveWatchlist(state, action) {
      state.activeWatchlistId = action.payload;
    },
    setConnectionStatus(state, action) {
      state.connectionStatus = action.payload;
    },
    applyTicksBatch(state, action) {
      for (const tick of action.payload) {
        state.prices[tick.symbol] = {
          symbol: tick.symbol,
          pricePaise: tick.pricePaise,
          prevClosePaise: tick.prevClosePaise,
          openPaise: tick.openPaise,
          highPaise: tick.highPaise,
          lowPaise: tick.lowPaise,
          volume: tick.volume,
          publishedAt: tick.publishedAt,
        };
      }
    },
    clearMarketError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchStocks.fulfilled, (state, action) => {
        state.stocks = action.payload;
        for (const s of action.payload) {
          if (!state.prices[s.symbol]) {
            state.prices[s.symbol] = {
              symbol: s.symbol,
              pricePaise: s.lastPricePaise,
              prevClosePaise: s.prevClosePaise,
              openPaise: s.dayOpenPaise,
              highPaise: s.dayHighPaise,
              lowPaise: s.dayLowPaise,
              volume: s.dayVolume,
              publishedAt: null,
            };
          }
        }
        if (!state.selectedSymbol && action.payload.length > 0) {
          state.selectedSymbol = action.payload[0].symbol;
        }
      })
      .addCase(fetchCandles.pending, (state) => {
        state.candlesLoading = true;
      })
      .addCase(fetchCandles.fulfilled, (state, action) => {
        state.candlesLoading = false;
        if (
          action.payload.symbol === state.selectedSymbol &&
          action.payload.timeframe === state.timeframe
        ) {
          state.candles = action.payload.candles;
        }
      })
      .addCase(fetchCandles.rejected, (state, action) => {
        state.candlesLoading = false;
        state.error = action.payload;
      })
      .addCase(fetchWatchlists.fulfilled, (state, action) => {
        state.watchlists = action.payload;
        if (
          action.payload.length > 0 &&
          (!state.activeWatchlistId || !action.payload.some((w) => w.id === state.activeWatchlistId))
        ) {
          state.activeWatchlistId = action.payload[0].id;
        }
        for (const wl of action.payload) {
          for (const item of wl.items) {
            if (!state.prices[item.symbol]) {
              state.prices[item.symbol] = {
                symbol: item.symbol,
                pricePaise: item.lastPricePaise,
                prevClosePaise: item.prevClosePaise,
                openPaise: item.dayOpenPaise,
                highPaise: item.dayHighPaise,
                lowPaise: item.dayLowPaise,
                volume: item.dayVolume,
                publishedAt: null,
              };
            }
          }
        }
      })
      .addCase(createWatchlist.fulfilled, (state, action) => {
        state.watchlists.push(action.payload);
        state.activeWatchlistId = action.payload.id;
      })
      .addCase(renameWatchlist.fulfilled, (state, action) => {
        const wl = state.watchlists.find((w) => w.id === action.payload.id);
        if (wl) wl.name = action.payload.name;
      })
      .addCase(deleteWatchlist.fulfilled, (state, action) => {
        state.watchlists = state.watchlists.filter((w) => w.id !== action.payload);
        if (state.activeWatchlistId === action.payload) {
          state.activeWatchlistId = state.watchlists[0]?.id ?? null;
        }
      })
      .addCase(addWatchlistItem.fulfilled, (state, action) => {
        const wl = state.watchlists.find((w) => w.id === action.payload.watchlistId);
        if (wl && !wl.items.some((i) => i.symbol === action.payload.item.symbol)) {
          wl.items.push(action.payload.item);
        }
      })
      .addCase(removeWatchlistItem.fulfilled, (state, action) => {
        const wl = state.watchlists.find((w) => w.id === action.payload.watchlistId);
        if (wl) {
          wl.items = wl.items.filter((i) => i.symbol !== action.payload.symbol);
        }
      });
  },
});

export const {
  selectSymbol,
  setTimeframe,
  setActiveWatchlist,
  setConnectionStatus,
  applyTicksBatch,
  clearMarketError,
} = marketSlice.actions;

export default marketSlice.reducer;
