import { DuckDBConnection as DuckDBAPIConnection } from '@duckdb/node-api';
import { Config } from '../config';
import { Logger } from '../logger';

/**
 * DuckDB connection wrapper
 * Ported from Go implementation
 */
export class DuckDBConnection {
  private db: DuckDBAPIConnection;
  private logger: Logger;

  constructor(config: Config, logger: Logger) {
    this.logger = logger;
    // Initialize with empty connection - will be created asynchronously
    this.db = {} as DuckDBAPIConnection;
    
    // We'll apply configuration asynchronously
    this.initAsync(config);
  }

  /**
   * Initialize the database connection asynchronously
   */
  private async initAsync(config: Config): Promise<void> {
    try {
      this.db = await DuckDBAPIConnection.create();
      await this.applyConfiguration(config);
    } catch (error) {
      this.logger.error('Failed to initialize DuckDB connection', { error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Wait for the connection to be initialized
   */
  private async waitForInitialization(): Promise<void> {
    // Check if connection is already initialized
    if (this.db && typeof this.db.run === 'function') {
      return;
    }
    
    // Wait for initialization to complete
    let retries = 0;
    const maxRetries = 50; // 5 seconds with 100ms intervals
    
    while (retries < maxRetries) {
      if (this.db && typeof this.db.run === 'function') {
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      retries++;
    }
    
    throw new Error('DuckDB connection initialization timed out');
  }

  /**
   * Apply DuckDB performance settings based on configuration
   */
  private async applyConfiguration(config: Config): Promise<void> {
    this.logger.info('DuckDB configuration', {
      memory_limit: config.duckdbMemoryLimit,
      threads: config.duckdbThreads,
      checkpoint_threshold: config.duckdbCheckpointThreshold,
      preserve_insertion_order: config.duckdbPreserveInsertionOrder,
    });

    const settings = [
      // Core performance settings from config
      `PRAGMA memory_limit='${config.duckdbMemoryLimit}'`,
      `PRAGMA threads=${config.duckdbThreads}`,
      `PRAGMA checkpoint_threshold='${config.duckdbCheckpointThreshold}'`,
      
      // Performance optimizations from DuckDB guide
      'PRAGMA enable_progress_bar=false', // Disable progress bar for performance
      
      // Parquet-specific optimizations
      'PRAGMA enable_object_cache=true',        // Cache parquet metadata
      'PRAGMA enable_http_metadata_cache=true', // Cache remote file metadata
    ];

    // Conditionally add preserve_insertion_order setting
    if (!config.duckdbPreserveInsertionOrder) {
      settings.push('PRAGMA preserve_insertion_order=false');
    }

    for (const pragma of settings) {
      await this.run(pragma);
    }
  }

  /**
   * Execute a query and return results
   */
  async query(sql: string, ...params: any[]): Promise<any[]> {
    try {
      await this.waitForInitialization();
      const result = await this.db.runAndReadAll(sql, params);
      return result.getRows();
    } catch (error) {
      this.logger.error('DuckDB query failed', { sql, params, error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Execute a query and return the first row
   */
  async queryRow(sql: string, ...params: any[]): Promise<any> {
    try {
      await this.waitForInitialization();
      const result = await this.db.runAndReadAll(sql, params);
      const rows = result.getRows();
      return rows.length > 0 ? rows[0] : null;
    } catch (error) {
      this.logger.error('DuckDB queryRow failed', { sql, params, error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Execute a query without returning results (for INSERT, UPDATE, etc.)
   */
  async run(sql: string, ...params: any[]): Promise<void> {
    try {
      await this.waitForInitialization();
      await this.db.run(sql, params);
    } catch (error) {
      this.logger.error('DuckDB run failed', { sql, params, error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Test the connection
   */
  async testConnection(): Promise<void> {
    try {
      // Try a simple query without column alias first
      const result = await this.queryRow('SELECT 1');
      this.logger.debug('DuckDB test query result', { result });
      
      // Check if result exists
      if (!result) {
        throw new Error('Connection test failed: no result returned');
      }
      
      // Check if any value in the result is 1
      const hasValueOne = Object.values(result).includes(1) || Object.values(result).includes('1');
      if (!hasValueOne) {
        throw new Error(`Connection test failed: unexpected result values ${JSON.stringify(result)}`);
      }
      
      this.logger.debug('DuckDB connection test passed');
    } catch (error) {
      this.logger.error('DuckDB connection test failed', { error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Close the connection
   */
  close(): void {
    try {
      this.db.closeSync();
      this.logger.debug('DuckDB connection closed');
    } catch (error) {
      this.logger.error('Failed to close DuckDB connection', { error: (error as Error).message });
    }
  }
}

/**
 * DuckDB connection pool for managing multiple connections
 */
export class DuckDBConnectionPool {
  private connections: DuckDBConnection[] = [];
  private config: Config;
  private logger: Logger;
  private maxConnections: number;
  private minConnections: number;

  constructor(config: Config, logger: Logger) {
    this.config = config;
    this.logger = logger;
    this.maxConnections = config.duckdbMaxOpenConns;
    this.minConnections = config.duckdbMaxIdleConns;
  }

  /**
   * Initialize the connection pool
   */
  async initializePool(): Promise<void> {
    this.logger.info('Initializing DuckDB connection pool', {
      maxConnections: this.maxConnections,
      minConnections: this.minConnections,
    });

    // Create minimum connections
    for (let i = 0; i < this.minConnections; i++) {
      const connection = new DuckDBConnection(this.config, this.logger);
      // Wait a bit for async initialization to complete
      await new Promise(resolve => setTimeout(resolve, 100));
      await connection.testConnection();
      this.connections.push(connection);
    }

    this.logger.info('DuckDB connection pool initialized', {
      currentConnections: this.connections.length,
    });
  }

  /**
   * Get a connection from the pool
   */
  async getConnection(): Promise<DuckDBConnection> {
    if (this.connections.length > 0) {
      const connection = this.connections.pop()!;
      this.logger.debug('Retrieved connection from pool', {
        remainingConnections: this.connections.length,
      });
      return connection;
    }

    if (this.connections.length < this.maxConnections) {
      this.logger.debug('Creating new connection', {
        currentConnections: this.connections.length,
        maxConnections: this.maxConnections,
      });
      const connection = new DuckDBConnection(this.config, this.logger);
      // Wait a bit for async initialization to complete
      await new Promise(resolve => setTimeout(resolve, 100));
      await connection.testConnection();
      return connection;
    }

    throw new Error('Connection pool exhausted');
  }

  /**
   * Return a connection to the pool
   */
  releaseConnection(connection: DuckDBConnection): void {
    if (this.connections.length < this.maxConnections) {
      this.connections.push(connection);
      this.logger.debug('Returned connection to pool', {
        currentConnections: this.connections.length,
      });
    } else {
      // Pool is full, close the connection
      connection.close();
      this.logger.debug('Closed excess connection', {
        currentConnections: this.connections.length,
      });
    }
  }

  /**
   * Close all connections in the pool
   */
  close(): void {
    this.logger.info('Closing DuckDB connection pool', {
      connectionsToClose: this.connections.length,
    });

    for (const connection of this.connections) {
      connection.close();
    }
    this.connections = [];
  }

  /**
   * Get pool statistics
   */
  getStats(): { available: number; max: number; min: number } {
    return {
      available: this.connections.length,
      max: this.maxConnections,
      min: this.minConnections,
    };
  }
}

/**
 * Create a new DuckDB connection
 */
export function createDuckDBConnection(config: Config, logger: Logger): DuckDBConnection {
  return new DuckDBConnection(config, logger);
}

/**
 * Create a new DuckDB connection pool
 */
export async function createDuckDBConnectionPool(config: Config, logger: Logger): Promise<DuckDBConnectionPool> {
  const pool = new DuckDBConnectionPool(config, logger);
  await pool.initializePool();
  return pool;
}