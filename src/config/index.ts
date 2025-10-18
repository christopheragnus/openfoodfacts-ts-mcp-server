import * as fs from 'fs-extra';
import * as path from 'path';

/**
 * Configuration interface for OpenFoodFacts MCP Server
 * Ported from Go implementation
 */
export interface Config {
  // Auth
  authToken: string;

  // Dataset config
  parquetUrl: string;
  dataDir: string;
  parquetPath: string;
  metadataPath: string;
  lockFile: string;

  // Refresh behavior
  refreshIntervalSeconds: number;
  disableRemoteCheck: boolean;
  ignoreLock: boolean;

  // Server
  port: string;

  // Environment
  environment: string; // "development" or "production"

  // DuckDB Performance Settings
  duckdbMemoryLimit: string; // e.g. "4GB", "8GB"
  duckdbThreads: number; // Number of threads
  duckdbCheckpointThreshold: string; // e.g. "1GB"
  duckdbPreserveInsertionOrder: boolean; // Allow reordering for performance

  // Connection Pool Settings for concurrent workloads
  duckdbMaxOpenConns: number; // Maximum open connections (default: 4)
  duckdbMaxIdleConns: number; // Maximum idle connections (default: 2)
  duckdbConnMaxLifetime: number; // Connection lifetime in minutes (default: 60)
}

/**
 * Default configuration values
 */
const DEFAULTS: Partial<Config> = {
  authToken: 'super-secret-token',
  parquetUrl: 'https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main/food.parquet',
  dataDir: './data',
  port: '8080',
  environment: 'production',
  refreshIntervalSeconds: 86400, // 24 hours
  disableRemoteCheck: false,
  ignoreLock: false,
  duckdbMemoryLimit: '4GB',
  duckdbThreads: 4,
  duckdbCheckpointThreshold: '1GB',
  duckdbPreserveInsertionOrder: true,
  duckdbMaxOpenConns: 4,
  duckdbMaxIdleConns: 2,
  duckdbConnMaxLifetime: 60,
};

/**
 * Load configuration from environment variables and .env file
 */
export function loadConfig(): Config {
  // Load .env file if it exists
  loadEnvFile();

  const dataDir = getEnv('DATA_DIR', DEFAULTS.dataDir!);
  
  const refreshIntervalSeconds = parseInt(getEnv('REFRESH_INTERVAL_SECONDS', '86400'), 10);
  const duckdbThreads = parseInt(getEnv('DUCKDB_THREADS', '4'), 10);
  const duckdbMaxOpenConns = parseInt(getEnv('DUCKDB_MAX_OPEN_CONNS', '4'), 10);
  const duckdbMaxIdleConns = parseInt(getEnv('DUCKDB_MAX_IDLE_CONNS', '2'), 10);
  const duckdbConnMaxLifetime = parseInt(getEnv('DUCKDB_CONN_MAX_LIFETIME', '60'), 10);

  const config: Config = {
    authToken: getEnv('OPENFOODFACTS_MCP_TOKEN', DEFAULTS.authToken!),
    parquetUrl: getEnv('PARQUET_URL', DEFAULTS.parquetUrl!),
    dataDir,
    parquetPath: getEnv('PARQUET_PATH', path.join(dataDir, 'product-database.parquet')),
    metadataPath: getEnv('METADATA_PATH', path.join(dataDir, 'metadata.json')),
    lockFile: getEnv('LOCK_FILE', path.join(dataDir, 'refresh.lock')),
    refreshIntervalSeconds: isNaN(refreshIntervalSeconds) ? DEFAULTS.refreshIntervalSeconds! : refreshIntervalSeconds,
    disableRemoteCheck: getEnv('DISABLE_REMOTE_CHECK', 'false').toLowerCase() === 'true',
    ignoreLock: getEnv('IGNORE_LOCK', 'false').toLowerCase() === 'true',
    port: getEnv('PORT', DEFAULTS.port!),
    environment: getEnv('ENV', DEFAULTS.environment!),
    duckdbMemoryLimit: getEnv('DUCKDB_MEMORY_LIMIT', DEFAULTS.duckdbMemoryLimit!),
    duckdbThreads: isNaN(duckdbThreads) ? DEFAULTS.duckdbThreads! : duckdbThreads,
    duckdbCheckpointThreshold: getEnv('DUCKDB_CHECKPOINT_THRESHOLD', DEFAULTS.duckdbCheckpointThreshold!),
    duckdbPreserveInsertionOrder: getEnv('DUCKDB_PRESERVE_INSERTION_ORDER', 'true').toLowerCase() === 'true',
    duckdbMaxOpenConns: isNaN(duckdbMaxOpenConns) ? DEFAULTS.duckdbMaxOpenConns! : Math.min(Math.max(duckdbMaxOpenConns, 1), 20),
    duckdbMaxIdleConns: isNaN(duckdbMaxIdleConns) ? DEFAULTS.duckdbMaxIdleConns! : Math.min(Math.max(duckdbMaxIdleConns, 1), 10),
    duckdbConnMaxLifetime: isNaN(duckdbConnMaxLifetime) ? DEFAULTS.duckdbConnMaxLifetime! : Math.max(duckdbConnMaxLifetime, 1),
  };

  return config;
}

/**
 * Check if running in development mode
 */
export function isDevelopment(config: Config): boolean {
  return config.environment === 'development';
}

/**
 * Get refresh interval as Duration in milliseconds
 */
export function getRefreshInterval(config: Config): number {
  return config.refreshIntervalSeconds * 1000;
}

/**
 * Load .env file if it exists
 */
function loadEnvFile(): void {
  const envPath = path.join(process.cwd(), '.env');
  
  if (fs.existsSync(envPath)) {
    try {
      const envContent = fs.readFileSync(envPath, 'utf8');
      const lines = envContent.split('\n');
      
      for (const line of lines) {
        const trimmedLine = line.trim();
        
        // Skip empty lines and comments
        if (!trimmedLine || trimmedLine.startsWith('#')) {
          continue;
        }
        
        // Parse KEY=VALUE format
        const parts = trimmedLine.split('=', 2);
        if (parts.length === 2) {
          const key = parts[0]!.trim();
          const value = parts[1]!.trim();
          
          // Only set if not already set in environment (CLI takes precedence)
          if (!process.env[key]) {
            process.env[key] = value;
          }
        }
      }
    } catch (error) {
      console.warn('Failed to load .env file:', error);
    }
  }
}

/**
 * Get environment variable with default value
 */
function getEnv(key: string, defaultValue: string): string {
  const value = process.env[key];
  return value !== undefined ? value : defaultValue;
}

/**
 * Create directories needed by the application
 */
export async function ensureDirectories(config: Config): Promise<void> {
  await fs.ensureDir(config.dataDir);
  await fs.ensureDir(path.dirname(config.lockFile));
}

/**
 * Validate configuration
 */
export function validateConfig(config: Config): string[] {
  const errors: string[] = [];
  
  if (!config.authToken || config.authToken === 'super-secret-token') {
    if (!isDevelopment(config)) {
      errors.push('OPENFOODFACTS_MCP_TOKEN must be set in production');
    }
  }
  
  if (config.duckdbThreads < 1 || config.duckdbThreads > 16) {
    errors.push('DUCKDB_THREADS must be between 1 and 16');
  }
  
  if (config.duckdbMaxOpenConns < 1 || config.duckdbMaxOpenConns > 20) {
    errors.push('DUCKDB_MAX_OPEN_CONNS must be between 1 and 20');
  }
  
  if (config.duckdbMaxIdleConns < 1 || config.duckdbMaxIdleConns > 10) {
    errors.push('DUCKDB_MAX_IDLE_CONNS must be between 1 and 10');
  }
  
  if (config.refreshIntervalSeconds < 300) { // 5 minutes minimum
    errors.push('REFRESH_INTERVAL_SECONDS must be at least 300 (5 minutes)');
  }
  
  const portNum = parseInt(config.port, 10);
  if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
    errors.push('PORT must be a valid port number (1-65535)');
  }
  
  return errors;
}