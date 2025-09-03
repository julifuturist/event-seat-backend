import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import { rateLimiter } from './middleware/rateLimiter.js';
import usersRouter from './routes/users.js';
import cacheRouter from './routes/cache.js';

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3001;

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// CORS configuration
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? ['http://localhost:3000'] // Add your production frontend URL
    : true, // Allow all origins in development
  credentials: true,
}));

// Compression middleware
app.use(compression());

// Request logging
app.use(morgan('combined'));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Apply rate limiting to all routes
app.use(rateLimiter.middleware());

// Health check endpoint (not rate limited heavily)
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Server is healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// API routes
app.use('/users', usersRouter);
app.use('/cache', cacheRouter);

// Root endpoint with API information
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Event Seats Backend API',
    version: '1.0.0',
    endpoints: {
      users: {
        'GET /users/:id': 'Get user by ID',
        'GET /users': 'Get all users',
        'POST /users': 'Create new user',
      },
      cache: {
        'GET /cache/status': 'Get cache statistics and performance metrics',
        'DELETE /cache': 'Clear the entire cache',
        'GET /cache/health': 'Health check for cache and queue systems',
      },
      system: {
        'GET /health': 'Server health check',
        'GET /': 'API information',
      },
    },
    rateLimiting: {
      limit: '10 requests per minute',
      burst: '5 requests per 10 seconds',
      headers: 'Rate limit info in response headers',
    },
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'Not Found',
    message: `Endpoint ${req.method} ${req.originalUrl} not found.`,
    availableEndpoints: ['/users', '/cache', '/health'],
  });
});

// Error handling middleware
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  
  res.status(500).json({
    success: false,
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' 
      ? err.message 
      : 'An unexpected error occurred.',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

// Graceful shutdown handling
const shutdown = (signal: string) => {
  console.warn(`Received ${signal}. Starting graceful shutdown...`);
  
  server.close((err) => {
    if (err) {
      console.error('Error during server shutdown:', err);
      process.exit(1);
    }
    
    console.warn('Server closed. Cleaning up resources...');
    
    // Cleanup resources
    rateLimiter.destroy();
    
    console.warn('Graceful shutdown completed');
    process.exit(0);
  });
  
  // Force shutdown after 10 seconds
  setTimeout(() => {
    console.error('Force shutdown after timeout');
    process.exit(1);
  }, 10000);
};

// Handle shutdown signals
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Handle uncaught exceptions and rejections
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Start server
const server = app.listen(PORT, () => {
  console.warn(`🚀 Server running on port ${PORT}`);
  console.warn(`📡 API documentation available at http://localhost:${PORT}`);
  console.warn(`🔧 Cache status at http://localhost:${PORT}/cache/status`);
  console.warn(`❤️  Health check at http://localhost:${PORT}/health`);
});

// Export for testing
export default app;
