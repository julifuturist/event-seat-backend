import { LRUCache } from '../cache/LRUCache.js';
import { dbQueue } from '../queue/AsyncQueue.js';

export interface User {
  id: number;
  name: string;
  email: string;
}

export interface UserCreationData {
  name: string;
  email: string;
}

class UserService {
  private cache: LRUCache<User>;
  private mockUsers: Map<number, User>;
  private nextId: number = 4;

  // Track response times for statistics
  private responseTimes: number[] = [];

  constructor() {
    this.cache = new LRUCache<User>(100, 60000); // 60 second TTL
    this.mockUsers = new Map([
      [1, { id: 1, name: "John Doe", email: "john@example.com" }],
      [2, { id: 2, name: "Jane Smith", email: "jane@example.com" }],
      [3, { id: 3, name: "Alice Johnson", email: "alice@example.com" }],
    ]);
  }

  async getUserById(id: number): Promise<User | null> {
    const startTime = Date.now();

    try {
      // Check cache first
      const cacheKey = `user:${id}`;
      const cachedUser = this.cache.get(cacheKey);
      
      if (cachedUser) {
        this.recordResponseTime(Date.now() - startTime);
        return cachedUser;
      }

      // Use queue to handle concurrent requests efficiently
      const user = await dbQueue.enqueue(
        () => this.fetchUserFromDatabase(id),
        {
          deduplicationKey: cacheKey, // Prevent duplicate requests for same user
          priority: 1,
          timeout: 5000,
        }
      );

      // Cache the result if user exists
      if (user) {
        this.cache.set(cacheKey, user);
      }

      this.recordResponseTime(Date.now() - startTime);
      return user;

    } catch (error) {
      this.recordResponseTime(Date.now() - startTime);
      throw error;
    }
  }

  async createUser(userData: UserCreationData): Promise<User> {
    const startTime = Date.now();

    try {
      // Validate email uniqueness
      const existingUsers = Array.from(this.mockUsers.values());
      const emailExists = existingUsers.some(user => user.email === userData.email);
      
      if (emailExists) {
        throw new Error(`User with email ${userData.email} already exists`);
      }

      const newUser: User = {
        id: this.nextId++,
        name: userData.name,
        email: userData.email,
      };

      // Use queue for database operation
      await dbQueue.enqueue(
        () => this.saveUserToDatabase(newUser),
        {
          priority: 2, // Higher priority for writes
          timeout: 10000,
        }
      );

      // Add to mock database and cache
      this.mockUsers.set(newUser.id, newUser);
      this.cache.set(`user:${newUser.id}`, newUser);

      this.recordResponseTime(Date.now() - startTime);
      return newUser;

    } catch (error) {
      this.recordResponseTime(Date.now() - startTime);
      throw error;
    }
  }

  async getAllUsers(): Promise<User[]> {
    const startTime = Date.now();

    try {
      const users = await dbQueue.enqueue(
        () => this.fetchAllUsersFromDatabase(),
        {
          priority: 0, // Lower priority for bulk operations
          timeout: 10000,
        }
      );

      // Cache individual users
      for (const user of users) {
        this.cache.set(`user:${user.id}`, user);
      }

      this.recordResponseTime(Date.now() - startTime);
      return users;

    } catch (error) {
      this.recordResponseTime(Date.now() - startTime);
      throw error;
    }
  }

  getCacheStatistics(): ReturnType<LRUCache<User>['getStatistics']> {
    return this.cache.getStatistics();
  }

  clearCache(): void {
    this.cache.clear();
  }

  getAverageResponseTime(): number {
    if (this.responseTimes.length === 0) return 0;
    return this.responseTimes.reduce((sum, time) => sum + time, 0) / this.responseTimes.length;
  }

  getResponseTimeStats(): { 
    average: number; 
    min: number; 
    max: number; 
    samples: number;
  } {
    if (this.responseTimes.length === 0) {
      return { average: 0, min: 0, max: 0, samples: 0 };
    }

    const average = this.getAverageResponseTime();
    const min = Math.min(...this.responseTimes);
    const max = Math.max(...this.responseTimes);

    return {
      average,
      min,
      max,
      samples: this.responseTimes.length,
    };
  }

  // Private methods to simulate database operations

  private async fetchUserFromDatabase(id: number): Promise<User | null> {
    // Simulate database delay
    await this.simulateNetworkDelay(200);
    
    const user = this.mockUsers.get(id);
    return user || null;
  }

  private async saveUserToDatabase(user: User): Promise<void> {
    // Simulate database write delay (usually longer than reads)
    await this.simulateNetworkDelay(300);
    
    // In a real implementation, this would save to database
    // For now, it's already saved to mockUsers in createUser
  }

  private async fetchAllUsersFromDatabase(): Promise<User[]> {
    // Simulate database delay for bulk operation
    await this.simulateNetworkDelay(400);
    
    return Array.from(this.mockUsers.values());
  }

  private simulateNetworkDelay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private recordResponseTime(time: number): void {
    this.responseTimes.push(time);
    
    // Keep only last 1000 response times
    if (this.responseTimes.length > 1000) {
      this.responseTimes = this.responseTimes.slice(-1000);
    }
  }

  destroy(): void {
    this.cache.destroy();
  }
}

export const userService = new UserService();
