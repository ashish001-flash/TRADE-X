const INITIAL_STOCKS = [
  { symbol: 'RELIANCE', name: 'Reliance Industries', price: 2500.50, change: 0 },
  { symbol: 'TCS', name: 'Tata Consultancy Services', price: 3400.20, change: 0 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', price: 1600.75, change: 0 },
  { symbol: 'INFY', name: 'Infosys', price: 1450.10, change: 0 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', price: 950.40, change: 0 }
];

let currentStocks = [...INITIAL_STOCKS];

const simulateMarket = () => {
  currentStocks = currentStocks.map(stock => {
    // Simulate a random price movement between -0.5% and +0.5%
    const volatility = 0.005;
    const changePercent = (Math.random() * volatility * 2) - volatility;
    const changeAmount = stock.price * changePercent;
    
    return {
      ...stock,
      price: Number((stock.price + changeAmount).toFixed(2)),
      change: Number(changeAmount.toFixed(2))
    };
  });
};

const initializeSocket = (io) => {
  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);
    
    // Send initial data
    socket.emit('market_data', currentStocks);

    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.id}`);
    });
  });

  // Broadcast market data every 1 second
  setInterval(() => {
    simulateMarket();
    io.emit('market_data', currentStocks);
  }, 1000);
};

module.exports = { initializeSocket };
