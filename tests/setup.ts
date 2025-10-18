// Test setup file
import 'dotenv/config';

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.ENV = 'test';
process.env.DATA_DIR = './test-data';
process.env.OPENFOODFACTS_MCP_TOKEN = 'test-token';
process.env.DUCKDB_MEMORY_LIMIT = '1GB';
process.env.DUCKDB_THREADS = '2';

// Mock console methods to reduce noise during tests
global.console = {
  ...console,
  // Uncomment to silence console.log during tests
  // log: jest.fn(),
  // debug: jest.fn(),
  // info: jest.fn(),
  // warn: jest.fn(),
  // error: jest.fn(),
};