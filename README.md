# 📈 TradeX – Real-Time Fintech Trading Platform

A full-stack paper trading platform designed to simulate real-world stock trading with live market data, real-time order updates, and virtual money.

TradeX allows users to practise buying and selling stocks, monitor market movements, manage portfolios, and track profit/loss without risking real money.

##  System Architecture

![TradeX System Architecture](https://raw.githubusercontent.com/ashish001-flash/TRADE-X/home-component/1.png)

For detailed system design, database relationships, API specifications, and order execution workflows, see [ARCHITECTURE.md](ARCHITECTURE.md).

##  What is TradeX?

TradeX is a paper trading platform where users can trade stocks using virtual money instead of real capital.

Users can:
- Register and receive ₹1,00,000 in virtual funds.
- Search stocks and create personalized watchlists.
- Monitor live simulated stock prices.
- View candlestick charts.
- Place, modify, and cancel market and limit orders.
- Track holdings, positions, available funds, and profit/loss.
- Receive instant order status updates without refreshing the page.

**Note:** Market prices are simulated. TradeX does not connect to real stock exchanges or execute real-money trades.

## ✨ Key Features

| Feature | Description |
|---|---|
| 🔐 Authentication | Secure registration and login |
| 💰 Virtual Wallet | Start with ₹1,00,000 virtual funds |
| 👀 Watchlist | Search and follow stocks |
| 📊 Live Market Data | Real-time simulated price updates |
| 🕯️ Candlestick Charts | 1-minute, 5-minute and daily intervals |
| 🛒 Order Management | Place, modify and cancel orders |
| 💼 Portfolio | Track holdings, positions and P&L |
| 🔔 Live Notifications | Instant order status updates |

## 🛠️ Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React.js | User interface |
| State Management | Redux Toolkit | Centralized application state |
| Styling | Tailwind CSS | Responsive UI |
| Charts | Lightweight Charts | Candlestick visualization |
| Backend | Node.js, Express.js | REST APIs and business logic |
| Real-time Communication | WebSockets | Live market and order updates |
| Messaging | Redis Pub/Sub | Distributing market events |
| Database | PostgreSQL | Persistent transactional data |
| Deployment | Docker, Docker Compose, Nginx | Containerization and routing |

## ⚙️ How TradeX Works

### 1. Real-Time Market Data Flow

1. The Market Simulator generates simulated stock prices.
2. Redis Pub/Sub distributes price updates to WebSocket gateways.
3. WebSocket gateways send updates to clients subscribed to those stocks.
4. Redux Toolkit updates the application state.
5. Watchlists and charts display the latest prices.

### 2. Order Execution Flow

1. A user places a market or limit order.
2. The API validates the order and checks available funds or holdings.
3. Required funds or quantities are blocked.
4. The order is stored with an `OPEN` status.
5. The Matching Engine checks whether the order can be executed.
6. Eligible orders are executed inside a PostgreSQL transaction.
7. WebSocket gateways broadcast the updated order status.
8. The user's portfolio is updated.

### 3. Transaction Consistency

TradeX uses PostgreSQL transactions and optimistic locking to prevent concurrent requests from incorrectly updating wallet balances or executing the same order more than once.

## 🎯 Engineering Goals

The following are design and performance targets, not yet verified production benchmarks.

| Goal | Approach | Status |
|---|---|---|
| 3,000+ concurrent users | Horizontally scalable WebSocket gateways | To be tested |
| Sub-50ms tick delivery | WebSockets and Redis Pub/Sub | To be measured |
| Transaction consistency | PostgreSQL transactions and optimistic locking | Planned |
| Smooth UI updates | Redux Toolkit and batched price updates | Planned |

## 🚀 Getting Started

### Prerequisites

- Node.js
- npm
- Docker and Docker Compose
- Git

### Clone the repository

```bash
git clone https://github.com/ashish001-flash/TRADE-X.git
cd TRADE-X
```

### Environment configuration

Once the application configuration is implemented:

```bash
cp .env.example .env
```

Configure the following environment variables:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | JWT signing secret |
| `CLIENT_URL` | Frontend origin allowed by the backend |

### Run with Docker Compose

Once `docker-compose.yml` and the application services are implemented:

```bash
docker compose up -d --build
```

**Note:** The complete application setup is still being developed. These commands describe the intended setup and will work once the required code, configuration, and Docker services are in place.

## 📁 Project Structure

```text
TRADE-X/
│
├── client/                 # React frontend
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── redux/
│   │   └── services/
│   │
├── server/
│   ├── api/                # Express REST API
│   ├── gateway/            # WebSocket gateway
│   ├── simulator/          # Market price simulator
│   └── engine/              # Order matching engine
│
├── db/                     # Database migrations and seeds
├── loadtest/               # Performance and load tests
├── docs/
│   └── images/             # Architecture diagrams
│
├── docker-compose.yml
├── .env.example
├── ARCHITECTURE.md
└── README.md
```

## 🗺️ Development Roadmap

- [ ] Database schema and migrations
- [ ] User authentication and virtual wallets
- [ ] Market simulator
- [ ] Redis Pub/Sub integration
- [ ] WebSocket gateway
- [ ] Watchlist and live charts
- [ ] Order management and matching engine
- [ ] Portfolio and P&L calculations
- [ ] Optimistic locking and concurrency handling
- [ ] Docker deployment
- [ ] Performance and load testing

## 🔮 Future Improvements

- Redis Streams or Kafka for durable event processing.
- Partial order execution.
- Partitioned matching engines.
- PostgreSQL read replicas.
- Advanced monitoring and observability.

## 👨‍💻 About the Project

TradeX is an individual full-stack engineering project focused on exploring real-world fintech system design, backend engineering, real-time communication, database consistency, and scalable application architecture.

The project is being developed with an emphasis on understanding how trading platforms handle concurrent requests, market data distribution, and reliable order execution.

## 📚 Documentation

- [System Architecture – HLD and LLD](ARCHITECTURE.md)

---

**TradeX – Learn, Trade, and Experiment Without Risk.**

*Educational paper trading project. Uses simulated market data and virtual money only.*
