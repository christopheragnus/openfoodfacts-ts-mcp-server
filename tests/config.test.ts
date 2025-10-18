import { loadConfig, validateConfig, isDevelopment } from '../src/config';

describe('Configuration', () => {
  beforeEach(() => {
    // Clear environment variables before each test
    delete process.env.OPENFOODFACTS_MCP_TOKEN;
    delete process.env.DATA_DIR;
    delete process.env.PORT;
    delete process.env.ENV;
    delete process.env.DUCKDB_MEMORY_LIMIT;
    delete process.env.DUCKDB_THREADS;
  });

  describe('loadConfig', () => {
    it('should load default configuration', () => {
      const config = loadConfig();
      
      expect(config.authToken).toBe('super-secret-token');
      expect(config.port).toBe('8080');
      expect(config.environment).toBe('production');
      expect(config.dataDir).toBe('./data');
      expect(config.duckdbMemoryLimit).toBe('4GB');
      expect(config.duckdbThreads).toBe(4);
    });

    it('should load configuration from environment variables', () => {
      process.env.OPENFOODFACTS_MCP_TOKEN = 'test-token';
      process.env.PORT = '3000';
      process.env.ENV = 'development';
      process.env.DATA_DIR = '/tmp/data';
      process.env.DUCKDB_MEMORY_LIMIT = '2GB';
      process.env.DUCKDB_THREADS = '8';

      const config = loadConfig();
      
      expect(config.authToken).toBe('test-token');
      expect(config.port).toBe('3000');
      expect(config.environment).toBe('development');
      expect(config.dataDir).toBe('/tmp/data');
      expect(config.duckdbMemoryLimit).toBe('2GB');
      expect(config.duckdbThreads).toBe(8);
    });

    it('should handle numeric environment variables', () => {
      process.env.REFRESH_INTERVAL_SECONDS = '7200';
      process.env.DUCKDB_THREADS = '6';
      process.env.DUCKDB_MAX_OPEN_CONNS = '8';
      process.env.DUCKDB_CONN_MAX_LIFETIME = '120';

      const config = loadConfig();
      
      expect(config.refreshIntervalSeconds).toBe(7200);
      expect(config.duckdbThreads).toBe(6);
      expect(config.duckdbMaxOpenConns).toBe(8);
      expect(config.duckdbConnMaxLifetime).toBe(120);
    });

    it('should handle boolean environment variables', () => {
      process.env.DUCKDB_PRESERVE_INSERTION_ORDER = 'false';
      process.env.DISABLE_REMOTE_CHECK = 'true';
      process.env.IGNORE_LOCK = 'true';

      const config = loadConfig();
      
      expect(config.duckdbPreserveInsertionOrder).toBe(false);
      expect(config.disableRemoteCheck).toBe(true);
      expect(config.ignoreLock).toBe(true);
    });
  });

  describe('validateConfig', () => {
    it('should validate a correct configuration', () => {
      process.env.OPENFOODFACTS_MCP_TOKEN = 'valid-token';
      process.env.ENV = 'development';
      
      const config = loadConfig();
      const errors = validateConfig(config);
      
      expect(errors).toHaveLength(0);
    });

    it('should detect missing auth token in production', () => {
      process.env.OPENFOODFACTS_MCP_TOKEN = 'super-secret-token';
      process.env.ENV = 'production';
      
      const config = loadConfig();
      const errors = validateConfig(config);
      
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain('OPENFOODFACTS_MCP_TOKEN must be set in production');
    });

    it('should validate DuckDB thread count', () => {
      process.env.DUCKDB_THREADS = '20';
      
      const config = loadConfig();
      const errors = validateConfig(config);
      
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain('DUCKDB_THREADS must be between 1 and 16');
    });

    it('should validate port number', () => {
      process.env.PORT = '99999';
      
      const config = loadConfig();
      const errors = validateConfig(config);
      
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain('PORT must be a valid port number');
    });

    it('should validate refresh interval', () => {
      process.env.REFRESH_INTERVAL_SECONDS = '60';
      
      const config = loadConfig();
      const errors = validateConfig(config);
      
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain('REFRESH_INTERVAL_SECONDS must be at least 300');
    });
  });

  describe('isDevelopment', () => {
    it('should return true for development environment', () => {
      process.env.ENV = 'development';
      const config = loadConfig();
      
      expect(isDevelopment(config)).toBe(true);
    });

    it('should return false for production environment', () => {
      process.env.ENV = 'production';
      const config = loadConfig();
      
      expect(isDevelopment(config)).toBe(false);
    });
  });
});