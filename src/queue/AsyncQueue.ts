type QueueItem<T> = {
  id: string;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timestamp: number;
  priority: number;
};

export interface QueueStatistics {
  pendingTasks: number;
  completedTasks: number;
  failedTasks: number;
  averageProcessingTime: number;
  activeWorkers: number;
  maxWorkers: number;
}

export class AsyncQueue {
  private queue: QueueItem<unknown>[] = [];
  private activeWorkers = 0;
  private maxWorkers: number;
  private stats: QueueStatistics;
  private processingTimes: number[] = [];
  private deduplicationMap: Map<string, Promise<unknown>> = new Map();

  constructor(maxWorkers: number = 5) {
    this.maxWorkers = maxWorkers;
    this.stats = {
      pendingTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      averageProcessingTime: 0,
      activeWorkers: 0,
      maxWorkers,
    };
  }

  async enqueue<T>(
    task: () => Promise<T>,
    options: {
      priority?: number;
      deduplicationKey?: string;
      timeout?: number;
    } = {}
  ): Promise<T> {
    const { priority = 0, deduplicationKey, timeout = 30000 } = options;

    // Handle deduplication
    if (deduplicationKey) {
      const existingPromise = this.deduplicationMap.get(deduplicationKey);
      if (existingPromise) {
        return existingPromise as Promise<T>;
      }
    }

    return new Promise<T>((resolve, reject) => {
      const id = this.generateId();
      const queueItem: QueueItem<T> = {
        id,
        task,
        resolve,
        reject,
        timestamp: Date.now(),
        priority,
      };

      // Insert based on priority (higher priority first)
      const insertIndex = this.queue.findIndex(item => item.priority < priority);
      if (insertIndex === -1) {
        this.queue.push(queueItem as QueueItem<unknown>);
      } else {
        this.queue.splice(insertIndex, 0, queueItem as QueueItem<unknown>);
      }

      this.stats.pendingTasks = this.queue.length;

      // Set up timeout
      const timeoutId = setTimeout(() => {
        this.removeFromQueue(id);
        reject(new Error(`Task ${id} timed out after ${timeout}ms`));
      }, timeout);

      // Override resolve/reject to clear timeout and handle deduplication
      const originalResolve = queueItem.resolve;
      const originalReject = queueItem.reject;

      queueItem.resolve = (value: T) => {
        clearTimeout(timeoutId);
        if (deduplicationKey) {
          this.deduplicationMap.delete(deduplicationKey);
        }
        originalResolve(value);
      };

      queueItem.reject = (error: Error) => {
        clearTimeout(timeoutId);
        if (deduplicationKey) {
          this.deduplicationMap.delete(deduplicationKey);
        }
        originalReject(error);
      };

      // Store promise for deduplication
      if (deduplicationKey) {
        const promise = new Promise<T>((res, rej) => {
          const originalRes = queueItem.resolve;
          const originalRej = queueItem.reject;
          queueItem.resolve = (value: T) => {
            originalRes(value);
            res(value);
          };
          queueItem.reject = (error: Error) => {
            originalRej(error);
            rej(error);
          };
        });
        this.deduplicationMap.set(deduplicationKey, promise);
      }

      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.activeWorkers >= this.maxWorkers || this.queue.length === 0) {
      return;
    }

    const queueItem = this.queue.shift();
    if (!queueItem) {
      return;
    }

    this.activeWorkers++;
    this.stats.activeWorkers = this.activeWorkers;
    this.stats.pendingTasks = this.queue.length;

    const startTime = Date.now();

    try {
      const result = await queueItem.task();
      const processingTime = Date.now() - startTime;
      
      this.updateProcessingStats(processingTime);
      this.stats.completedTasks++;
      
      queueItem.resolve(result);
    } catch (error) {
      const processingTime = Date.now() - startTime;
      this.updateProcessingStats(processingTime);
      this.stats.failedTasks++;
      
      queueItem.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.activeWorkers--;
      this.stats.activeWorkers = this.activeWorkers;
      
      // Continue processing if there are more tasks
      if (this.queue.length > 0) {
        setImmediate(() => this.processQueue());
      }
    }
  }

  private removeFromQueue(id: string): void {
    const index = this.queue.findIndex(item => item.id === id);
    if (index !== -1) {
      this.queue.splice(index, 1);
      this.stats.pendingTasks = this.queue.length;
    }
  }

  private updateProcessingStats(processingTime: number): void {
    this.processingTimes.push(processingTime);
    
    // Keep only last 100 processing times for average calculation
    if (this.processingTimes.length > 100) {
      this.processingTimes = this.processingTimes.slice(-100);
    }
    
    this.stats.averageProcessingTime = 
      this.processingTimes.reduce((sum, time) => sum + time, 0) / this.processingTimes.length;
  }

  private generateId(): string {
    return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  getStatistics(): QueueStatistics {
    return { ...this.stats };
  }

  clear(): void {
    // Reject all pending tasks
    for (const item of this.queue) {
      item.reject(new Error('Queue cleared'));
    }
    
    this.queue = [];
    this.deduplicationMap.clear();
    this.stats.pendingTasks = 0;
  }

  isEmpty(): boolean {
    return this.queue.length === 0 && this.activeWorkers === 0;
  }

  size(): number {
    return this.queue.length;
  }

  destroy(): void {
    this.clear();
  }
}

// Singleton instance for database operations
export const dbQueue = new AsyncQueue(3); // Limit to 3 concurrent database operations
