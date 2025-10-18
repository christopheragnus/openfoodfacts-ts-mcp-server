import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  ErrorCode,
  McpError
} from '@modelcontextprotocol/sdk/types.js';
import express from 'express';
import { loadConfig, ensureDirectories, validateConfig } from './config';
import { createLogger } from './logger';
import { createDatasetManager } from './dataset/manager';
import { createQueryEngine } from './database/query-engine';
import { createBearerTokenAuth } from './auth/bearer';
import { parseCliArgs, updateConfigWithCliOptions, getModeDescription } from './cli/parser';
import { ToolHandlers } from './tools/handlers';

/**
 * Main application class
 * Ported from Go implementation
 */
class OpenFoodFactsMCPServer {
  private config: any;
  private logger: any;
  private datasetManager: any;
  private queryEngine: any;
  private mcpServer: Server;
  private toolHandlers: ToolHandlers;

  constructor() {
    // Parse CLI arguments
    const cliOptions = parseCliArgs();
    
    // Load configuration
    this.config = loadConfig();
    this.config = updateConfigWithCliOptions(this.config, cliOptions);
    
    // Validate configuration
    const errors = validateConfig(this.config);
    if (errors.length > 0) {
      console.error('Configuration errors:');
      errors.forEach(error => console.error(`  - ${error}`));
      process.exit(1);
    }
    
    // Create logger
    this.logger = createLogger(this.config, cliOptions.stdio);
    
    // Create MCP server
    this.mcpServer = new Server(
      {
        name: 'openfoodfacts-mcp-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );
    
    this.toolHandlers = new ToolHandlers(this.queryEngine, this.logger);
  }

  /**
   * Initialize the server
   */
  async initialize(): Promise<void> {
    const cliOptions = parseCliArgs();
    const modeDescription = getModeDescription(cliOptions);
    
    this.logger.info(`🔌 Starting OpenFoodFacts MCP Server in ${modeDescription}`, {
      mode: cliOptions.fetchDb ? 'fetch-db' : (cliOptions.stdio ? 'stdio' : 'http'),
      description: modeDescription,
      auth: cliOptions.stdio ? 'not required for stdio mode' : 'Bearer token required',
      transport: cliOptions.stdio ? 'stdio pipes' : 'HTTP/JSON-RPC 2.0',
      port: cliOptions.stdio ? undefined : this.config.port,
    });

    // Ensure directories exist
    await ensureDirectories(this.config);

    // Initialize dataset manager
    this.datasetManager = createDatasetManager(
      this.config.parquetUrl,
      this.config.parquetPath,
      this.config.metadataPath,
      this.config.lockFile,
      this.config,
      this.logger
    );

    // Ensure dataset is available
    await this.datasetManager.ensureDataset();

    // Initialize query engine
    this.queryEngine = await createQueryEngine(
      this.config.parquetPath,
      this.config,
      this.logger
    );

    // Test connection
    await this.queryEngine.testConnection();

    // Create tool handlers
    this.toolHandlers = new ToolHandlers(this.queryEngine, this.logger);

    // Register tools
    this.registerTools();
  }

  /**
   * Register MCP tools
   */
  private registerTools(): void {
    // Register tool list handler
    this.mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: [
          {
            name: 'search_products_by_brand_and_name',
            description: 'Search for branded products by their brand and product name. This tool can only be used if brand and product name are both provided and non-empty.',
            inputSchema: {
              type: 'object',
              properties: {
                name: {
                  type: 'string',
                  description: 'Product name to search for. Required and must be a non-empty string.',
                },
                brand: {
                  type: 'string',
                  description: 'Brand name to search for. Required and must be a non-empty string.',
                },
                limit: {
                  type: 'number',
                  description: 'Maximum number of results (default: 3, max: 10)',
                  default: 3,
                  minimum: 1,
                  maximum: 10,
                },
              },
              required: ['name', 'brand'],
            },
          },
          {
            name: 'search_by_barcode',
            description: 'Search for a product by its barcode (UPC/EAN)',
            inputSchema: {
              type: 'object',
              properties: {
                barcode: {
                  type: 'string',
                  description: 'The barcode (UPC/EAN) to search for',
                },
              },
              required: ['barcode'],
            },
          },
          {
            name: 'search_products_by_brand_and_name_simplified',
            description: 'Search for branded products by their brand and product name returning simplified nutrients. This tool can only be used if brand and product name are both provided and non-empty.',
            inputSchema: {
              type: 'object',
              properties: {
                name: {
                  type: 'string',
                  description: 'Product name to search for. Required and must be a non-empty string.',
                },
                brand: {
                  type: 'string',
                  description: 'Brand name to search for. Required and must be a non-empty string.',
                },
                limit: {
                  type: 'number',
                  description: 'Maximum number of results (default: 1, max: 10)',
                  default: 1,
                  minimum: 1,
                  maximum: 10,
                },
              },
              required: ['name', 'brand'],
            },
          },
        ],
      };
    });

    // Register tool call handlers
    this.toolHandlers.registerTools(this.mcpServer);
  }

  /**
   * Run in fetch-db mode
   */
  async runFetchDbMode(): Promise<void> {
    this.logger.info('🗄️  Starting database fetch', {
      mode: 'fetch-db',
      description: 'Download and cache the OpenFoodFacts dataset',
      targetDir: this.config.dataDir,
    });

    this.logger.info('⚠️  Large dataset warning', {
      message: 'The OpenFoodFacts dataset is approximately 4+ GB in size',
      note: 'Initial download may take several minutes depending on your internet connection',
    });

    // Dataset fetch is already done in initialize()
    this.logger.info('✅ Database fetch completed successfully', {
      parquetPath: this.config.parquetPath,
      metadataPath: this.config.metadataPath,
    });
  }

  /**
   * Run in STDIO mode
   */
  async runStdioMode(): Promise<void> {
    this.logger.info('🔌 Starting OpenFoodFacts MCP Server in STDIO mode', {
      mode: 'stdio',
      description: 'Local MCP server for Claude Desktop integration',
      auth: 'not required for stdio mode',
      transport: 'stdio pipes',
    });

    const transport = new StdioServerTransport();
    await this.mcpServer.connect(transport);
    this.logger.info('MCP server running on stdio');
  }

  /**
   * Run in HTTP mode
   */
  async runHttpMode(): Promise<void> {
    this.logger.info('🌐 Starting OpenFoodFacts MCP Server in HTTP mode', {
      mode: 'http',
      description: 'Remote MCP server with API key authentication',
      auth: 'Bearer token required (except /health endpoint)',
      transport: 'HTTP/JSON-RPC 2.0',
      port: this.config.port,
    });

    // Log the authentication token for easy access
    this.logger.info('🔑 Authentication token', {
      token: this.config.authToken,
      usage: `Use this token in Authorization header as: Bearer ${this.config.authToken}`
    });

    const app = express();
    app.use(express.json());

    // Create authenticator
    const authenticator = createBearerTokenAuth(this.config.authToken);

    // Health endpoint (no auth required)
    app.get('/health', async (_req, res) => {
      try {
        await this.queryEngine.healthCheck();
        res.json({ status: 'healthy' });
      } catch (error) {
        this.logger.error('Health check failed', { error: (error as Error).message });
        res.status(503).json({
          status: 'unhealthy',
          error: (error as Error).message,
        });
      }
    });

    // MCP endpoint with authentication
    app.post('/mcp', async (req, res): Promise<void> => {
      // Log authentication attempt
      this.logger.debug('Authentication attempt', {
        hasAuthHeader: !!req.headers.authorization,
        authHeaderType: req.headers.authorization?.split(' ')[0],
        configuredToken: this.config.authToken.substring(0, 4) + '...'
      });

      // Check authentication
      if (!authenticator.isAuthorized(req)) {
        this.logger.warn('Authentication failed', {
          hasAuthHeader: !!req.headers.authorization,
          authHeader: req.headers.authorization?.substring(0, 20) + '...',
          expectedToken: this.config.authToken.substring(0, 4) + '...'
        });
        
        authenticator.setUnauthorizedHeaders(res);
        res.status(401).json({
          jsonrpc: '2.0',
          id: req.body.id,
          error: {
            code: -32000,
            message: 'Authentication required. Use the session token shown in the console when starting the server.'
          }
        });
        return;
      }

      this.logger.debug('Authentication successful');

      try {
        const { method, params, id } = req.body;
        
        // Handle different MCP methods
        switch (method) {
          case 'initialize':
            // Handle initialization request
            res.json({
              jsonrpc: '2.0',
              id,
              result: {
                protocolVersion: '2024-11-05',
                capabilities: {
                  tools: {},
                },
                serverInfo: {
                  name: 'openfoodfacts-mcp-server',
                  version: '1.0.0',
                },
              },
            });
            break;
            
          case 'tools/list':
            // Directly return the tools list
            res.json({
              jsonrpc: '2.0',
              id,
              result: {
                tools: [
                  {
                    name: 'search_products_by_brand_and_name',
                    description: 'Search for branded products by their brand and product name. This tool can only be used if brand and product name are both provided and non-empty.',
                    inputSchema: {
                      type: 'object',
                      properties: {
                        name: {
                          type: 'string',
                          description: 'Product name to search for. Required and must be a non-empty string.',
                        },
                        brand: {
                          type: 'string',
                          description: 'Brand name to search for. Required and must be a non-empty string.',
                        },
                        limit: {
                          type: 'number',
                          description: 'Maximum number of results (default: 3, max: 10)',
                          default: 3,
                          minimum: 1,
                          maximum: 10,
                        },
                      },
                      required: ['name', 'brand'],
                    },
                  },
                  {
                    name: 'search_by_barcode',
                    description: 'Search for a product by its barcode (UPC/EAN)',
                    inputSchema: {
                      type: 'object',
                      properties: {
                        barcode: {
                          type: 'string',
                          description: 'The barcode (UPC/EAN) to search for',
                        },
                      },
                      required: ['barcode'],
                    },
                  },
                  {
                    name: 'search_products_by_brand_and_name_simplified',
                    description: 'Search for branded products by their brand and product name returning simplified nutrients. This tool can only be used if brand and product name are both provided and non-empty.',
                    inputSchema: {
                      type: 'object',
                      properties: {
                        name: {
                          type: 'string',
                          description: 'Product name to search for. Required and must be a non-empty string.',
                        },
                        brand: {
                          type: 'string',
                          description: 'Brand name to search for. Required and must be a non-empty string.',
                        },
                        limit: {
                          type: 'number',
                          description: 'Maximum number of results (default: 1, max: 10)',
                          default: 1,
                          minimum: 1,
                          maximum: 10,
                        },
                      },
                      required: ['name', 'brand'],
                    },
                  },
                ],
              }
            });
            break;
            
          case 'tools/call':
            // Directly call the tool handler
            const callResult = await this.toolHandlers.handleCallTool(params);
            res.json({
              jsonrpc: '2.0',
              id,
              result: callResult
            });
            break;
            
          default:
            res.status(400).json({
              jsonrpc: '2.0',
              id,
              error: {
                code: -32601,
                message: `Method not found: ${method}`
              }
            });
        }
      } catch (error) {
        this.logger.error('MCP request failed', {
          method: req.body.method,
          error: (error as Error).message
        });
        
        // Return proper MCP error response
        let errorCode = ErrorCode.InternalError;
        let errorMessage = 'Internal server error';
        
        if (error instanceof McpError) {
          errorCode = error.code;
          errorMessage = error.message;
        }
        
        res.status(200).json({
          jsonrpc: '2.0',
          id: req.body.id,
          error: {
            code: errorCode,
            message: errorMessage
          }
        });
      }
    });

    // Start server
    app.listen(this.config.port, () => {
      this.logger.info(`HTTP server running on port ${this.config.port}`);
    });
  }

  /**
   * Clean up resources
   */
  async cleanup(): Promise<void> {
    if (this.queryEngine) {
      this.queryEngine.close();
    }
  }
}

/**
 * Main entry point
 */
async function main(): Promise<void> {
  const server = new OpenFoodFactsMCPServer();
  
  try {
    await server.initialize();
    
    const cliOptions = parseCliArgs();
    
    if (cliOptions.fetchDb) {
      await server.runFetchDbMode();
    } else if (cliOptions.stdio) {
      await server.runStdioMode();
    } else {
      await server.runHttpMode();
    }
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  console.log('Received SIGINT, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  process.exit(0);
});

// Run main function
if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}

export { OpenFoodFactsMCPServer };