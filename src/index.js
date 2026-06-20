import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import logo from './logo.svg';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <div style={{ textAlign: 'center', padding: '40px' }}>
      <img src={logo} alt="TradeX Logo" style={{ width: '220px', marginBottom: '24px' }} />
      <h1>Welcome to TradeX</h1>
      <p>Image rendering is now working from the local src folder.</p>
    </div>
  </React.StrictMode>
);

