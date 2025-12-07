const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const amqp = require('amqplib');

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3002;
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://admin:admin@localhost:5672';
const QUEUE_NAME = 'click_events';

app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'logs' });
});

// Get all history (paginated)
app.get('/api/history', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const skip = (page - 1) * limit;

    const [history, total] = await Promise.all([
      prisma.clickHistory.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      }),
      prisma.clickHistory.count()
    ]);

    res.json({
      data: history,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching history:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get history statistics
app.get('/api/history/stats', async (req, res) => {
  try {
    const [totalClicks, totalIncreases, totalDecreases] = await Promise.all([
      prisma.clickHistory.count(),
      prisma.clickHistory.count({ where: { action: 'increase' } }),
      prisma.clickHistory.count({ where: { action: 'decrease' } })
    ]);

    const totalValue = await prisma.clickHistory.aggregate({
      _sum: {
        amount: true
      }
    });

    res.json({
      totalEvents: totalClicks,
      totalIncreases,
      totalDecreases,
      totalValueChange: totalValue._sum.amount || 0
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ error: error.message });
  }
});

// Delete all history
app.delete('/api/history', async (req, res) => {
  try {
    const result = await prisma.clickHistory.deleteMany({});
    res.json({
      message: 'History cleared successfully',
      deleted: result.count
    });
  } catch (error) {
    console.error('Error clearing history:', error);
    res.status(500).json({ error: error.message });
  }
});

// Message Queue Consumer
async function startMessageConsumer() {
  try {
    console.log('🔌 Connecting to RabbitMQ...');
    const connection = await amqp.connect(RABBITMQ_URL);
    const channel = await connection.createChannel();

    await channel.assertQueue(QUEUE_NAME, { durable: true });

    console.log(`📨 Waiting for messages in queue: ${QUEUE_NAME}`);

    channel.consume(QUEUE_NAME, async (msg) => {
      if (msg !== null) {
        try {
          const event = JSON.parse(msg.content.toString());
          console.log('📥 Received event:', event);

          // Save to database
          await prisma.clickHistory.create({
            data: {
              action: event.action,
              amount: event.amount,
              oldValue: event.oldValue,
              newValue: event.newValue,
              reason: event.reason || null,
              metadata: event.metadata ? JSON.stringify(event.metadata) : null
            }
          });

          console.log('✅ Event saved to database');
          channel.ack(msg);
        } catch (error) {
          console.error('❌ Error processing message:', error);
          // Reject and don't requeue if JSON is invalid
          channel.nack(msg, false, false);
        }
      }
    }, { noAck: false });

    console.log('✅ Message consumer started successfully');

    // Handle connection close
    connection.on('close', () => {
      console.error('❌ RabbitMQ connection closed. Reconnecting in 5 seconds...');
      setTimeout(startMessageConsumer, 5000);
    });

    connection.on('error', (err) => {
      console.error('❌ RabbitMQ connection error:', err.message);
    });

  } catch (error) {
    console.error('❌ Failed to start message consumer:', error.message);
    console.log('🔄 Retrying in 5 seconds...');
    setTimeout(startMessageConsumer, 5000);
  }
}

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Logs Service running on port ${PORT}`);
  startMessageConsumer();
});
