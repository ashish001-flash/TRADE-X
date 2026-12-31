import { configureStore } from '@reduxjs/toolkit';
import marketReducer from './marketSlice';
import tradingReducer from './tradingSlice';
import userReducer from './userSlice';

export const store = configureStore({
  reducer: {
    user: userReducer,
    market: marketReducer,
    trading: tradingReducer,
  },
});
