import { Router, Request, Response } from 'express';
import { userService } from '../services/UserService.js';
import { dbQueue } from '../queue/AsyncQueue.js';

const router = Router();

// GET /cache-status - Get cache statistics and performance metrics
router.get('/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheStats = userService.getCacheStatistics();
    const queueStats = dbQueue.getStatistics();
    const responseTimeStats = userService.getResponseTimeStats();

    const status = {
      cache: {
        size: cacheStats.size,
        maxSize: cacheStats.maxSize,
        hits: cacheStats.hits,
        misses: cacheStats.misses,
        hitRate: Math.round(cacheStats.hitRate * 100 * 100) / 100, // Round to 2 decimal places
        hitRatePercentage: `${Math.round(cacheStats.hitRate * 100)}%`,
      },
      queue: {
        pendingTasks: queueStats.pendingTasks,
        completedTasks: queueStats.completedTasks,
        failedTasks: queueStats.failedTasks,
        activeWorkers: queueStats.activeWorkers,
        maxWorkers: queueStats.maxWorkers,
        averageProcessingTime: Math.round(queueStats.averageProcessingTime * 100) / 100,
      },
      performance: {
        averageResponseTime: Math.round(responseTimeStats.average * 100) / 100,
        minResponseTime: responseTimeStats.min,
        maxResponseTime: responseTimeStats.max,
        responseSamples: responseTimeStats.samples,
      },
      server: {
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: new Date().toISOString(),
      },
    };

    res.json({
      success: true,
      data: status,
    });

  } catch (error) {
    console.error('Error getting cache status:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred while fetching cache status.',
    });
  }
});

// DELETE /cache - Clear the entire cache
router.delete('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheStatsBefore = userService.getCacheStatistics();
    
    userService.clearCache();
    
    const cacheStatsAfter = userService.getCacheStatistics();

    res.json({
      success: true,
      message: 'Cache cleared successfully.',
      data: {
        itemsCleared: cacheStatsBefore.size,
        before: {
          size: cacheStatsBefore.size,
          hits: cacheStatsBefore.hits,
          misses: cacheStatsBefore.misses,
        },
        after: {
          size: cacheStatsAfter.size,
          hits: cacheStatsAfter.hits,
          misses: cacheStatsAfter.misses,
        },
      },
    });

  } catch (error) {
    console.error('Error clearing cache:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'An unexpected error occurred while clearing the cache.',
    });
  }
});

// GET /cache/health - Simple health check for cache and queue systems
router.get('/health', async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheStats = userService.getCacheStatistics();
    const queueStats = dbQueue.getStatistics();
    const responseTimeStats = userService.getResponseTimeStats();

    // Determine health status
    const isHealthy = 
      queueStats.failedTasks / (queueStats.completedTasks + queueStats.failedTasks || 1) < 0.1 && // Less than 10% failure rate
      responseTimeStats.average < 5000 && // Less than 5 second average response time
      queueStats.pendingTasks < 100; // Less than 100 pending tasks

    const healthStatus = {
      status: isHealthy ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      checks: {
        cache: {
          status: 'healthy',
          hitRate: `${Math.round(cacheStats.hitRate * 100)}%`,
        },
        queue: {
          status: queueStats.failedTasks / (queueStats.completedTasks + queueStats.failedTasks || 1) < 0.1 ? 'healthy' : 'degraded',
          pendingTasks: queueStats.pendingTasks,
          failureRate: `${Math.round((queueStats.failedTasks / (queueStats.completedTasks + queueStats.failedTasks || 1)) * 100)}%`,
        },
        performance: {
          status: responseTimeStats.average < 5000 ? 'healthy' : 'degraded',
          averageResponseTime: `${Math.round(responseTimeStats.average)}ms`,
        },
      },
    };

    const statusCode = isHealthy ? 200 : 503;
    res.status(statusCode).json({
      success: isHealthy,
      data: healthStatus,
    });

  } catch (error) {
    console.error('Error checking cache health:', error);
    res.status(503).json({
      success: false,
      data: {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: 'Failed to check system health',
      },
    });
  }
});

export default router;
