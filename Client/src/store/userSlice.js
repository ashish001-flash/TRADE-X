import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import api, { extractApiError } from '../services/api';

export const fetchMe = createAsyncThunk('user/fetchMe', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/auth/me');
    return res.data;
  } catch {
    return rejectWithValue(null);
  }
});

export const loginUser = createAsyncThunk('user/login', async (credentials, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/login', credentials);
    return res.data;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Login failed'));
  }
});

export const registerUser = createAsyncThunk('user/register', async (payload, { rejectWithValue }) => {
  try {
    const res = await api.post('/auth/register', payload);
    return res.data;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Registration failed'));
  }
});

export const logoutUser = createAsyncThunk('user/logout', async () => {
  try {
    await api.post('/auth/logout');
  } catch {
    // always clear local state on logout
  }
});

export const fetchWallet = createAsyncThunk('user/fetchWallet', async (_, { rejectWithValue }) => {
  try {
    const res = await api.get('/wallet');
    return res.data;
  } catch (err) {
    return rejectWithValue(extractApiError(err, 'Failed to fetch wallet'));
  }
});

const initialState = {
  user: null,
  wallet: {
    availablePaise: '0',
    blockedPaise: '0',
    totalPaise: '0',
    version: 1,
  },
  isAuthenticated: false,
  initializing: true,
  authLoading: false,
  error: null,
};

const userSlice = createSlice({
  name: 'user',
  initialState,
  reducers: {
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchMe.pending, (state) => {
        state.initializing = true;
      })
      .addCase(fetchMe.fulfilled, (state, action) => {
        state.initializing = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.wallet = action.payload.wallet;
      })
      .addCase(fetchMe.rejected, (state) => {
        state.initializing = false;
        state.isAuthenticated = false;
        state.user = null;
      })
      .addCase(loginUser.pending, (state) => {
        state.authLoading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.authLoading = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.wallet = action.payload.wallet;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.authLoading = false;
        state.error = action.payload;
      })
      .addCase(registerUser.pending, (state) => {
        state.authLoading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.authLoading = false;
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.wallet = action.payload.wallet;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.authLoading = false;
        state.error = action.payload;
      })
      .addCase(logoutUser.fulfilled, (state) => {
        state.isAuthenticated = false;
        state.user = null;
        state.wallet = initialState.wallet;
        state.error = null;
      })
      .addCase(fetchWallet.fulfilled, (state, action) => {
        state.wallet = action.payload;
      });
  },
});

export const { clearAuthError } = userSlice.actions;
export default userSlice.reducer;
