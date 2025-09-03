export interface CacheStatistics {
  hits: number;
  misses: number;
  size: number;
  maxSize: number;
  hitRate: number;
}

interface CacheNode<T> {
  key: string;
  value: T;
  timestamp: number;
  ttl: number;
  prev: CacheNode<T> | null;
  next: CacheNode<T> | null;
}

export class LRUCache<T> {
  private maxSize: number;
  private ttlMs: number;
  private cache: Map<string, CacheNode<T>>;
  private head: CacheNode<T> | null = null;
  private tail: CacheNode<T> | null = null;
  private stats: CacheStatistics;
  private cleanupInterval: NodeJS.Timer;

  constructor(maxSize: number = 100, ttlMs: number = 60000) {
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
    this.cache = new Map();
    this.stats = {
      hits: 0,
      misses: 0,
      size: 0,
      maxSize,
      hitRate: 0,
    };

    // Background cleanup task every 30 seconds
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 30000);
  }

  get(key: string): T | null {
    const node = this.cache.get(key);
    
    if (!node) {
      this.stats.misses++;
      this.updateHitRate();
      return null;
    }

    // Check if expired
    if (this.isExpired(node)) {
      this.delete(key);
      this.stats.misses++;
      this.updateHitRate();
      return null;
    }

    // Move to front (most recently used)
    this.moveToFront(node);
    this.stats.hits++;
    this.updateHitRate();
    
    return node.value;
  }

  set(key: string, value: T, customTtl?: number): void {
    const existingNode = this.cache.get(key);
    
    if (existingNode) {
      // Update existing node
      existingNode.value = value;
      existingNode.timestamp = Date.now();
      existingNode.ttl = customTtl || this.ttlMs;
      this.moveToFront(existingNode);
      return;
    }

    // Create new node
    const newNode: CacheNode<T> = {
      key,
      value,
      timestamp: Date.now(),
      ttl: customTtl || this.ttlMs,
      prev: null,
      next: null,
    };

    // Add to cache
    this.cache.set(key, newNode);
    this.addToFront(newNode);
    this.stats.size++;

    // Evict if necessary
    if (this.cache.size > this.maxSize) {
      this.evictLeastRecentlyUsed();
    }
  }

  delete(key: string): boolean {
    const node = this.cache.get(key);
    if (!node) {
      return false;
    }

    this.cache.delete(key);
    this.removeFromList(node);
    this.stats.size--;
    return true;
  }

  clear(): void {
    this.cache.clear();
    this.head = null;
    this.tail = null;
    this.stats.size = 0;
    // Don't reset hit/miss stats as they're cumulative
  }

  has(key: string): boolean {
    const node = this.cache.get(key);
    return node !== undefined && !this.isExpired(node);
  }

  size(): number {
    return this.cache.size;
  }

  getStatistics(): CacheStatistics {
    return { ...this.stats };
  }

  cleanup(): void {
    const now = Date.now();
    const expiredKeys: string[] = [];

    for (const [key, node] of this.cache.entries()) {
      if (this.isExpired(node, now)) {
        expiredKeys.push(key);
      }
    }

    for (const key of expiredKeys) {
      this.delete(key);
    }

    console.warn(`Cache cleanup: removed ${expiredKeys.length} expired entries`);
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.clear();
  }

  private isExpired(node: CacheNode<T>, currentTime?: number): boolean {
    const now = currentTime || Date.now();
    return now - node.timestamp > node.ttl;
  }

  private moveToFront(node: CacheNode<T>): void {
    if (node === this.head) {
      return; // Already at front
    }

    // Remove from current position
    this.removeFromList(node);
    
    // Add to front
    this.addToFront(node);
  }

  private addToFront(node: CacheNode<T>): void {
    node.next = this.head;
    node.prev = null;

    if (this.head) {
      this.head.prev = node;
    }

    this.head = node;

    if (!this.tail) {
      this.tail = node;
    }
  }

  private removeFromList(node: CacheNode<T>): void {
    if (node.prev) {
      node.prev.next = node.next;
    } else {
      this.head = node.next;
    }

    if (node.next) {
      node.next.prev = node.prev;
    } else {
      this.tail = node.prev;
    }
  }

  private evictLeastRecentlyUsed(): void {
    if (!this.tail) {
      return;
    }

    const lru = this.tail;
    this.cache.delete(lru.key);
    this.removeFromList(lru);
    this.stats.size--;
  }

  private updateHitRate(): void {
    const total = this.stats.hits + this.stats.misses;
    this.stats.hitRate = total > 0 ? this.stats.hits / total : 0;
  }
}
