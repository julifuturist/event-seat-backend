import { Request, Response, NextFunction } from 'express';

interface RateLimitBucket {
  tokens: number;
  lastRefill: number;
  burstTokens: number;
  burstWindow: number[];
}

interface RateLimitConfig {
  windowMs: number; // Time window in ms (1 minute = 60000ms)
  maxRequests: number; // Max requests per window (10)
  burstWindowMs: number; // Burst window in ms (10 seconds = 10000ms)
  burstMaxRequests: number; // Max requests in burst window (5)
  skipSuccessfulRequests: boolean;
  skipFailedRequests: boolean;
  keyGenerator?: (req: Request) => string;
  message?: string;
}

export class RateLimiter {
  private buckets: Map<string, RateLimitBucket> = new Map();
  private config: RateLimitConfig;
  private cleanupInterval: NodeJS.Timer;

  constructor(config: Partial<RateLimitConfig> = {}) {
    this.config = {
      windowMs: 60000, // 1 minute
      maxRequests: 10, // 10 requests per minute
      burstWindowMs: 10000, // 10 seconds
      burstMaxRequests: 5, // 5 requests in 10 seconds
      skipSuccessfulRequests: false,
      skipFailedRequests: false,
      keyGenerator: (req: Request) => req.ip || 'unknown',
      message: 'Too many requests. Please try again later.',
      ...config,
    };

    // Cleanup old buckets every 5 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 5 * 60 * 1000);
  }

  middleware() {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const key = this.config.keyGenerator!(req);
      const now = Date.now();
      
      let bucket = this.buckets.get(key);
      if (!bucket) {
        bucket = {
          tokens: this.config.maxRequests,
          lastRefill: now,
          burstTokens: this.config.burstMaxRequests,
          burstWindow: [],
        };
        this.buckets.set(key, bucket);
      }

      // Refill tokens based on time elapsed
      this.refillTokens(bucket, now);
      
      // Clean up old burst requests
      this.cleanupBurstWindow(bucket, now);

      // Check burst limit
      if (bucket.burstWindow.length >= this.config.burstMaxRequests) {
        res.status(429).json({
          error: 'Rate limit exceeded',
          message: `Too many requests in burst window. Max ${this.config.burstMaxRequests} requests per ${this.config.burstWindowMs / 1000} seconds.`,
          retryAfter: Math.ceil((bucket.burstWindow[0] + this.config.burstWindowMs - now) / 1000),
        });
        return;
      }

      // Check regular rate limit
      if (bucket.tokens < 1) {
        const resetTime = bucket.lastRefill + this.config.windowMs;
        const retryAfter = Math.ceil((resetTime - now) / 1000);
        
        res.status(429).json({
          error: 'Rate limit exceeded',
          message: `Too many requests. Max ${this.config.maxRequests} requests per ${this.config.windowMs / 1000} seconds.`,
          retryAfter,
        });
        return;
      }

      // Allow request - consume tokens
      bucket.tokens--;
      bucket.burstWindow.push(now);

      // Add rate limit headers
      res.set({
        'X-RateLimit-Limit': this.config.maxRequests.toString(),
        'X-RateLimit-Remaining': Math.floor(bucket.tokens).toString(),
        'X-RateLimit-Reset': new Date(bucket.lastRefill + this.config.windowMs).toISOString(),
        'X-RateLimit-Burst-Limit': this.config.burstMaxRequests.toString(),
        'X-RateLimit-Burst-Remaining': (this.config.burstMaxRequests - bucket.burstWindow.length).toString(),
      });

      // Handle response completion to potentially skip counting failed/successful requests
      res.on('finish', () => {
        const shouldSkip = 
          (this.config.skipSuccessfulRequests && res.statusCode < 400) ||
          (this.config.skipFailedRequests && res.statusCode >= 400);

        if (shouldSkip) {
          // Refund the token
          bucket!.tokens = Math.min(bucket!.tokens + 1, this.config.maxRequests);
          // Remove from burst window
          bucket!.burstWindow.pop();
        }
      });

      next();
    };
  }

  private refillTokens(bucket: RateLimitBucket, now: number): void {
    const timeSinceLastRefill = now - bucket.lastRefill;
    
    if (timeSinceLastRefill >= this.config.windowMs) {
      // Full refill if a complete window has passed
      bucket.tokens = this.config.maxRequests;
      bucket.lastRefill = now;
    } else {
      // Partial refill based on time elapsed
      const refillRate = this.config.maxRequests / this.config.windowMs;
      const tokensToAdd = Math.floor(timeSinceLastRefill * refillRate);
      
      if (tokensToAdd > 0) {
        bucket.tokens = Math.min(bucket.tokens + tokensToAdd, this.config.maxRequests);
        bucket.lastRefill += tokensToAdd / refillRate;
      }
    }
  }

  private cleanupBurstWindow(bucket: RateLimitBucket, now: number): void {
    bucket.burstWindow = bucket.burstWindow.filter(
      timestamp => now - timestamp < this.config.burstWindowMs
    );
  }

  private cleanup(): void {
    const now = Date.now();
    const expiredKeys: string[] = [];

    for (const [key, bucket] of this.buckets.entries()) {
      // Remove buckets that haven't been used in the last 10 minutes
      if (now - bucket.lastRefill > 10 * 60 * 1000) {
        expiredKeys.push(key);
      }
    }

    for (const key of expiredKeys) {
      this.buckets.delete(key);
    }

    if (expiredKeys.length > 0) {
      console.warn(`RateLimiter cleanup: removed ${expiredKeys.length} expired buckets`);
    }
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.buckets.clear();
  }

  // Get current statistics
  getStats(): { totalBuckets: number; buckets: Array<{ key: string; tokens: number; burstRequests: number }> } {
    const buckets: Array<{ key: string; tokens: number; burstRequests: number }> = [];
    
    for (const [key, bucket] of this.buckets.entries()) {
      buckets.push({
        key,
        tokens: bucket.tokens,
        burstRequests: bucket.burstWindow.length,
      });
    }

    return {
      totalBuckets: this.buckets.size,
      buckets,
    };
  }
}

// Default rate limiter instance
export const rateLimiter = new RateLimiter();
