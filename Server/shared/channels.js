export const CHANNELS = {
  ticksAll: 'ticks:all',
  orderEvents: 'order.events',
  ticksSymbol: (symbol) => `ticks:${symbol.toUpperCase()}`,
  ordersUser: (userId) => `orders:user:${userId}`,
};
