import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import api, { extractApiError } from '../services/api';

export const fetchOrders = createAsyncThunk('trading/fetchOrders', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/orders', { params: { limit: 100, offset: 0 } });
    return res.data.orders;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to fetch orders'));
  }
});

export const fetchPortfolio = createAsyncThunk('trading/fetchPortfolio', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/portfolio');
    return res.data;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to fetch portfolio'));
  }
});

export const fetchLedger = createAsyncThunk('trading/fetchLedger', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/wallet/ledger', { params: { limit: 100, offset: 0 } });
    return res.data.entries;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to fetch ledger'));
  }
});

export const placeOrder = createAsyncThunk(
  'trading/placeOrder',
  async ({ payload, idempotencyKey }, { rejectWithValue }) => {
    try {
      const res = await api.post('/orders', payload, {
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      });
      return res.data.order;
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to place order'));
    }
  }
);

export const modifyOrder = createAsyncThunk(
  'trading/modifyOrder',
  async ({ id, payload }, { rejectWithValue }) => {
    try {
      const res = await api.patch(`/orders/${id}`, payload);
      return res.data.order;
    } catch (err) {
      return rejectWithValue(extractApiError(err, 'Failed to modify order'));
    }
  }
);

export const cancelOrder = createAsyncThunk('trading/cancelOrder', async (id, { rejectWithValue }) => {
  try {
    const res = await api.delete(`/orders/${id}`);
    return res.data.order;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to cancel order'));
  }
});

const initialState = {
  orders: [],
  holdings: [],
  positions: [],
  summary: {
    totalInvestedPaise: '0',
    currentValuePaise: '0',
    unrealisedPnlPaise: '0',
    realisedPnlPaise: '0',
    dayPnlPaise: '0',
  },
  ledger: [],
  notifications: [],
  submitting: false,
  error: null,
};

let notifSeq = 1;

const tradingSlice = createSlice({
  name: 'trading',
  initialState,
  reducers: {
    upsertOrderFromWs(state, action) {
      const incoming = action.payload;
      const idx = state.orders.findIndex((o) => o.id === incoming.id);
      if (idx === -1) {
        state.orders.unshift(incoming);
      } else {
        state.orders[idx] = incoming;
      }
    },
    pushNotification(state, action) {
      state.notifications.unshift({
        id: notifSeq++,
        createdAt: Date.now(),
        ...action.payload,
      });
      if (state.notifications.length > 5) {
        state.notifications.pop();
      }
    },
    dismissNotification(state, action) {
      state.notifications = state.notifications.filter((n) => n.id !== action.payload);
    },
    clearTradingError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchOrders.fulfilled, (state, action) => {
        state.orders = action.payload;
      })
      .addCase(fetchPortfolio.fulfilled, (state, action) => {
        state.holdings = action.payload.holdings;
        state.positions = action.payload.positions;
        state.summary = action.payload.summary;
      })
      .addCase(fetchLedger.fulfilled, (state, action) => {
        state.ledger = action.payload;
      })
      .addCase(placeOrder.pending, (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addCase(placeOrder.fulfilled, (state, action) => {
        state.submitting = false;
        const idx = state.orders.findIndex((o) => o.id === action.payload.id);
        if (idx === -1) {
          state.orders.unshift(action.payload);
        } else {
          state.orders[idx] = action.payload;
        }
      })
      .addCase(placeOrder.rejected, (state, action) => {
        state.submitting = false;
        state.error = action.payload;
      })
      .addCase(modifyOrder.fulfilled, (state, action) => {
        const idx = state.orders.findIndex((o) => o.id === action.payload.id);
        if (idx !== -1) state.orders[idx] = action.payload;
      })
      .addCase(cancelOrder.fulfilled, (state, action) => {
        const idx = state.orders.findIndex((o) => o.id === action.payload.id);
        if (idx !== -1) state.orders[idx] = action.payload;
      });
  },
});

export const {
  upsertOrderFromWs,
  pushNotification,
  dismissNotification,
  clearTradingError,
} = tradingSlice.actions;

export default tradingSlice.reducer;
