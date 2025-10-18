import { Command } from 'commander';
import { Config } from '../config';

/**
 * CLI options interface
 */
export interface CliOptions {
  stdio: boolean;
  fetchDb: boolean;
  port?: string;
  dataDir?: string;
  token?: string;
}

/**
 * Parse command line arguments
 * Ported from Go implementation
 */
export function parseCliArgs(): CliOptions {
  const program = new Command();
  
  program
    .name('openfoodfacts-mcp-server')
    .description('OpenFoodFacts MCP Server with DuckDB')
    .version('1.0.0');

  program
    .option('--stdio', 'Run in stdio mode for local Claude Desktop integration (default: HTTP mode for remote deployment)')
    .option('--fetch-db', 'Fetch the database and exit (useful for downloading the dataset without starting the server)')
    .option('--port <port>', 'Port to run the HTTP server on (default: 8080)')
    .option('--data-dir <dir>', 'Directory to store data files (default: ./data)')
    .option('--token <token>', 'Authentication token for HTTP mode');

  program.parse(process.argv);
  
  const options = program.opts();
  
  return {
    stdio: options.stdio || false,
    fetchDb: options.fetchDb || false,
    port: options.port,
    dataDir: options.dataDir,
    token: options.token,
  };
}

/**
 * Update config with CLI options
 */
export function updateConfigWithCliOptions(config: Config, options: CliOptions): Config {
  const updatedConfig = { ...config };
  
  if (options.port) {
    updatedConfig.port = options.port;
  }
  
  if (options.dataDir) {
    updatedConfig.dataDir = options.dataDir;
    updatedConfig.parquetPath = `${options.dataDir}/product-database.parquet`;
    updatedConfig.metadataPath = `${options.dataDir}/metadata.json`;
    updatedConfig.lockFile = `${options.dataDir}/refresh.lock`;
  }
  
  if (options.token) {
    updatedConfig.authToken = options.token;
  }
  
  return updatedConfig;
}

/**
 * Get mode description based on options
 */
export function getModeDescription(options: CliOptions): string {
  if (options.fetchDb) {
    return 'Database fetch mode';
  } else if (options.stdio) {
    return 'STDIO mode for Claude Desktop';
  } else {
    return 'HTTP mode for remote deployment';
  }
}