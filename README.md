📈 TradeX

A real-time fintech trading platform with live market data, instant order updates and virtual money.

## 1. System Architecture

![TradeX System Architecture](https://github.com/ashish001-flash/TRADE-X/blob/home-component/1.png?raw=true)


2. What TradeX does

TradeX is a paper trading platform: you can practise buying and selling shares with virtual money while prices move live on screen. Market data is simulated.

In simple words: you log in, pick some stocks, watch their prices change, place an order, and see your portfolio update.

: Features
	Feature -> What you can do
🔐	Secure login	Register and start with ₹1,00,000 virtual funds
👀	Watchlist	Search stocks and follow live prices
🕯️	Live charts	View 1 minute, 5 minute and daily candles
🛒	Orders	Place, change and cancel market or limit orders
💼	Portfolio	Check holdings, positions, funds and profit/loss
🔔	Instant updates	See order status change without refreshing
🎯 Engineering Goals
Goal	How I will achieve it	Status

Support 3,000+ concurrent users	Stateless WebSocket gateways behind Nginx	⏳ To be tested
Deliver ticks in under 50 ms	WebSockets with Redis Pub/Sub	⏳ To be measured
Keep transactions correct	PostgreSQL transactions with optimistic locking	🔨 Planned
Keep the UI smooth	Redux Toolkit with batched price updates	🔨 Planned
🧩 How It Works

TradeX system architecture

📡 How a price reaches your screen
The market simulator creates a new price.
Redis Pub/Sub passes it to every WebSocket server.
Each server sends it only to users watching that stock.
Redux stores it, and the watchlist and chart update.
🧾 What happens when you place an order
Matching Engine
Database
API
Matching Engine
Database
API
Trader
Buy 10 shares
Check and block funds
Order is OPEN
New order (via Redis)
Execute when price matches
Order is EXECUTED (live, via WebSocket)
Trader
🔒 Why optimistic locking?

Imagine two orders trying to spend the same money at the same moment. Each wallet has a version number. An update succeeds only if the version has not changed since it was read. The other request must read the new balance and try again, so money is never spent twice.

🛠 Tech Stack
Layer	Technology	Why
Frontend	React, Redux Toolkit, Tailwind CSS	Fast, organised interface
Charts	Lightweight Charts	Candlestick charts
Backend	Node.js, Express.js	REST APIs
Real-time	WebSockets, Redis Pub/Sub	Two-way live data
Database	PostgreSQL	Reliable transactions
Deployment	Docker Compose, Nginx	Run and balance services
🚀 Getting Started

These steps will work once the code is added.

You need: Node.js, Docker with Docker Compose, and Git.

bash
git clone https://github.com/<your-username>/tradex.git
cd tradex
cp .env.example .env
docker compose up -d --build
Variable	Purpose
DATABASE_URL	PostgreSQL connection
REDIS_URL	Redis connection
JWT_SECRET	Signs login sessions
CLIENT_URL	Allowed frontend address
📁 Project Structure
tradex/
├── client/              # React + Redux app
├── server/
│   ├── api/             # REST API
│   ├── gateway/         # WebSocket server
│   ├── simulator/       # Market price generator
│   └── engine/          # Order matching
├── db/                  # Migrations and seed data
├── loadtest/            # Performance tests
├── docker-compose.yml
├── ARCHITECTURE.md      # Detailed HLD and LLD
└── README.md

🗺 My Build Roadmap
[ ] Database design and authentication
[ ] Market simulator and WebSocket streaming
[ ] Watchlist and live charts
[ ] Orders and matching engine
[ ] Portfolio pages
[ ] Concurrency tests and load testing

Educational project. Simulated data, no real money.
