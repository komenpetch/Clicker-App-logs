# Clicker Application - Logs Service

History/Logs tracking service for the Clicker Application using event-driven architecture with RabbitMQ message queue.

## Overview

The Logs Service is a microservice that:
- Subscribes to click events via RabbitMQ message queue
- Records all click history (increases and decreases)
- Provides REST API for querying history and statistics
- Works independently from the main backend service

## Architecture

```
Backend (Publisher)
    ↓ publishes events to
RabbitMQ Message Queue (click_events)
    ↓ consumed by
Logs Service (Subscriber)
    ↓ saves to
MySQL Database (click_history table)
    ↑ queried by
Frontend (via REST API)
```

## Event Schema

Events published to the message queue have the following structure:

```json
{
  "action": "increase",           // "increase" or "decrease"
  "amount": 2,                    // amount of change
  "oldValue": 10,                 // value before change
  "newValue": 12,                 // value after change
  "reason": "manual_click",       // reason: "manual_click", "auto_click", or "purchase_upgrade"
  "metadata": {                   // optional additional data
    "userId": 1,
    "upgradesActive": ["double_click"]
  }
}
```

## Database Schema

```prisma
model ClickHistory {
  id          Int      @id @default(autoincrement())
  action      String   // "increase" or "decrease"
  amount      Int      // amount of change
  oldValue    Int      // value before change
  newValue    Int      // value after change
  reason      String?  // reason for change
  metadata    String?  // JSON string for additional data
  createdAt   DateTime @default(now())
}
```

## API Endpoints

### GET /health
Health check endpoint

**Response:**
```json
{
  "status": "ok",
  "service": "logs"
}
```

### GET /api/history
Get paginated history

**Query Parameters:**
- `page` (optional): Page number (default: 1)
- `limit` (optional): Items per page (default: 50)

**Response:**
```json
{
  "data": [
    {
      "id": 1,
      "action": "increase",
      "amount": 2,
      "oldValue": 10,
      "newValue": 12,
      "reason": "manual_click",
      "metadata": "{\"userId\":1}",
      "createdAt": "2025-12-07T10:30:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 100,
    "totalPages": 2
  }
}
```

### GET /api/history/stats
Get history statistics

**Response:**
```json
{
  "totalEvents": 150,
  "totalIncreases": 120,
  "totalDecreases": 30,
  "totalValueChange": 450
}
```

### DELETE /api/history
Clear all history

**Response:**
```json
{
  "message": "History cleared successfully",
  "deleted": 150
}
```

## Environment Variables

```env
PORT=3002
DATABASE_URL=mysql://root:password@localhost:3306/clicker_db
RABBITMQ_URL=amqp://admin:admin@localhost:5672
```

## Running Locally

### Prerequisites
- Node.js 18+
- MySQL
- RabbitMQ

### Installation

```bash
npm install
```

### Database Setup

```bash
# Generate Prisma client
npx prisma generate

# Run migrations
npx prisma migrate deploy
```

### Start Service

```bash
npm start
```

For development with auto-reload:

```bash
npm run dev
```

## Docker Deployment

The service is automatically deployed via docker-compose:

```yaml
logs:
  build:
    context: ../clicker-app-logs
    dockerfile: Dockerfile
  container_name: clicker-logs
  environment:
    DATABASE_URL: mysql://root:password@mysql:3306/clicker_db
    PORT: 3002
    RABBITMQ_URL: amqp://admin:admin@rabbitmq:5672
  ports:
    - "3002:3002"
  depends_on:
    - mysql
    - rabbitmq
```

## Message Queue Details

### Queue Configuration
- **Queue Name**: `click_events`
- **Durable**: Yes (survives RabbitMQ restarts)
- **Auto-Delete**: No
- **Acknowledgment**: Manual (ensures reliable message processing)

### Consumer Behavior
- Automatically reconnects if RabbitMQ connection is lost
- Retries every 5 seconds on connection failure
- Rejects invalid messages (malformed JSON)
- Acknowledges messages after successful database save

## Event Sources

Events are published by the backend service in these scenarios:

1. **Manual Click** (`manual_click`)
   - User clicks the "Click Me!" button
   - Action: `increase`
   - Amount: Current clicks per click value

2. **Auto Click** (`auto_click`)
   - Automatic clicks generated every second
   - Action: `increase`
   - Amount: Total auto-click rate from upgrades

3. **Purchase Upgrade** (`purchase_upgrade`)
   - User purchases an upgrade
   - Action: `decrease`
   - Amount: Cost of the upgrade

## Frontend Integration

The frontend History page (`/history`) displays:
- Paginated table of all events
- Statistics dashboard
- Real-time updates when events occur
- Clear history functionality

**Environment Variable:**
```env
REACT_APP_LOGS_API_URL=http://localhost:3002
```

## Monitoring

### Logs
The service logs all important events:
- `📨 Waiting for messages in queue: click_events` - Consumer started
- `📥 Received event: {...}` - Event received from queue
- `✅ Event saved to database` - Event successfully processed
- `❌ Error processing message` - Error occurred

### Health Check
Monitor service health:
```bash
curl http://localhost:3002/health
```

## Troubleshooting

### Consumer not receiving messages
1. Check RabbitMQ connection:
   ```bash
   curl http://localhost:15672
   # Login: admin / admin
   ```
2. Verify queue exists: Check "Queues" tab in RabbitMQ management
3. Check backend is publishing events
4. Review logs service console output

### Database connection issues
1. Verify MySQL is running
2. Check DATABASE_URL is correct
3. Run migrations: `npx prisma migrate deploy`

### Message processing errors
1. Check message format matches event schema
2. Review logs for error details
3. Verify database table exists and is accessible

## Performance Considerations

- Events are processed asynchronously via message queue
- Database writes happen in the background
- No impact on main application performance
- Can handle high throughput of click events
- Pagination prevents large data transfers

## Future Enhancements

Potential improvements:
- Event filtering by date range
- Export history to CSV/JSON
- Real-time WebSocket updates to frontend
- Event aggregation and analytics
- Retention policies for old events
- Multiple queue support for different event types
