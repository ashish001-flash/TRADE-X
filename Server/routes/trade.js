const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretjwtkey';

// Middleware to authenticate user
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'Unauthorized' });
  
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

router.post('/order', authenticate, async (req, res) => {
  const { symbol, type, quantity, price } = req.body;
  const totalCost = quantity * price;
  
  if (quantity <= 0) return res.status(400).json({ error: 'Invalid quantity' });

  try {
    // Run everything in a transaction to ensure data integrity
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: req.userId }, include: { holdings: true } });
      
      if (type === 'BUY') {
        if (user.balance < totalCost) throw new Error('Insufficient balance');
        
        // Deduct balance
        await tx.user.update({
          where: { id: user.id },
          data: { balance: { decrement: totalCost } }
        });

        // Update holding
        const existingHolding = user.holdings.find(h => h.symbol === symbol);
        if (existingHolding) {
          const newTotalQty = existingHolding.quantity + quantity;
          const newAvgPrice = ((existingHolding.quantity * existingHolding.avgPrice) + totalCost) / newTotalQty;
          await tx.holding.update({
            where: { id: existingHolding.id },
            data: { quantity: newTotalQty, avgPrice: newAvgPrice }
          });
        } else {
          await tx.holding.create({
            data: { userId: user.id, symbol, quantity, avgPrice: price }
          });
        }
      } else if (type === 'SELL') {
        const existingHolding = user.holdings.find(h => h.symbol === symbol);
        if (!existingHolding || existingHolding.quantity < quantity) {
          throw new Error('Insufficient holdings');
        }

        // Add to balance
        await tx.user.update({
          where: { id: user.id },
          data: { balance: { increment: totalCost } }
        });

        // Update holding
        const newQty = existingHolding.quantity - quantity;
        if (newQty === 0) {
          await tx.holding.delete({ where: { id: existingHolding.id } });
        } else {
          await tx.holding.update({
            where: { id: existingHolding.id },
            data: { quantity: newQty }
          });
        }
      } else {
        throw new Error('Invalid order type');
      }

      // Record Order
      const order = await tx.order.create({
        data: { userId: user.id, symbol, type, quantity, price, status: 'COMPLETED' }
      });

      // Return updated user state
      return await tx.user.findUnique({
        where: { id: req.userId },
        include: { holdings: true, orders: { orderBy: { timestamp: 'desc' } } }
      });
    });

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(400).json({ error: error.message || 'Trade failed' });
  }
});

module.exports = router;
