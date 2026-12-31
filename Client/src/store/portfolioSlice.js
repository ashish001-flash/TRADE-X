import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../services/api';

export const executeOrder = createAsyncThunk('portfolio/executeOrder', async (orderData, { rejectWithValue }) => {
  try {
    const response = await api.post('/trade/order', orderData);
    return response.data; // This returns the updated user object from the backend
  } catch (error) {
    return rejectWithValue(error.response.data.error || 'Order failed');
  }
});

const initialState = {
  loading: false,
  error: null,
};

const portfolioSlice = createSlice({
  name: 'portfolio',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder.addCase(executeOrder.pending, (state) => {
      state.loading = true;
      state.error = null;
    });
    builder.addCase(executeOrder.fulfilled, (state, action) => {
      state.loading = false;
      // We don't store balance/holdings here anymore, they are in the user slice!
      // But wait, the original logic had them here. Let's rely on the user object in userSlice
      // so we don't duplicate state.
    });
    builder.addCase(executeOrder.rejected, (state, action) => {
      state.loading = false;
      state.error = action.payload;
    });
  }
});

export default portfolioSlice.reducer;
