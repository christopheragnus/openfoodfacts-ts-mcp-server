# OpenFoodFacts MCP Server (TypeScript) 🔌

A TypeScript implementation of the OpenFoodFacts MCP (Model Context Protocol) server that provides access to the Open Food Facts dataset using DuckDB and parquet for fast queries. Supports both local Claude Desktop integration and remote deployment with authentication.

## Features ✨

- **Dual Mode Operation**: STDIO mode for Claude Desktop, HTTP mode for remote deployment
- **DuckDB Integration**: High-performance analytical database with parquet support
- **Dataset Management**: Automatic downloading, caching, and metadata tracking
- **Authentication**: Bearer token authentication for HTTP mode
- **Product Search**: Search by brand/name, barcode lookup, and simplified results
- **Structured Logging**: Comprehensive logging with different levels
- **Configuration Management**: Environment-based configuration with validation
- **Health Checks**: Database connectivity and file health monitoring

## Usage 💻

This MCP server can operate in three distinct modes:

### 1. **STDIO Mode** (Local Claude Desktop Integration)

- **Use case**: Local development and Claude Desktop integration
- **Command**: `npm run dev -- --stdio`
- **Transport**: stdio pipes
- **Authentication**: None required
- **Perfect for**: Claude Desktop, local development, testing

### 2. **HTTP Mode** (Remote Deployment)

- **Use case**: Remote MCP server accessible over the internet
- **Command**: `npm run dev`
- **Transport**: HTTP with JSON-RPC 2.0
- **Authentication**: Bearer token required (except `/health` endpoint)
- **Perfect for**: Shared deployments, cloud hosting, team access

### 3. **Fetch Database Mode**

- **Use case**: Download dataset and exit
- **Command**: `npm run fetch-db`
- **Purpose**: Pre-populating dataset cache

## Installation 📦

### Prerequisites

- Node.js 18+ 
- npm or yarn
- 4GB+ free disk space for the dataset

### Setup

1. **Clone and install dependencies**:
   ```bash
   git clone <repository-url>
   cd openfoodfacts-ts-mcp-server
   npm install
   ```

2. **Configure environment**:
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Build the project**:
   ```bash
   npm run build
   ```

## Configuration ⚙️

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OPENFOODFACTS_MCP_TOKEN` | Yes (HTTP mode) | - | Bearer token for authentication |
| `DATA_DIR` | No | `./data` | Directory for dataset storage |
| `PORT` | No | `8080` | HTTP server port (HTTP mode only) |
| `ENV` | No | `production` | Environment (development/production) |
| `DUCKDB_MEMORY_LIMIT` | No | `4GB` | DuckDB memory limit (2GB, 4GB, 8GB, etc.) |
| `DUCKDB_THREADS` | No | `4` | Number of DuckDB threads (1-16) |
| `DUCKDB_CHECKPOINT_THRESHOLD` | No | `1GB` | Checkpoint threshold (512MB, 1GB, 2GB) |
| `DUCKDB_PRESERVE_INSERTION_ORDER` | No | `true` | Preserve insertion order (false for better performance) |

## Local Setup for Claude Desktop (STDIO Mode)

### 1. Fetch the Database

```bash
npm run fetch-db
```

### 2. Configure Claude Desktop

Add this to your Claude Desktop MCP settings (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "openfoodfacts": {
      "command": "node",
      "args": ["/path/to/openfoodfacts-ts-mcp-server/dist/index.js", "--stdio"],
      "env": {
        "OPENFOODFACTS_MCP_TOKEN": "your-secret-token",
        "DATA_DIR": "/full/path/to/openfoodfacts-ts-mcp-server/data",
        "ENV": "development"
      }
    }
  }
}
```

### 3. Try it Out

Restart Claude Desktop. The MCP server will automatically start and be ready for food product queries.

## Remote Deployment (HTTP Mode)

### Environment Variables

For production deployment (HTTP mode), configure these environment variables:

```bash
# Required: Authentication
OPENFOODFACTS_MCP_TOKEN=your-production-secret-token

# Optional: Data management
DATA_DIR=./data
PARQUET_URL=https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main/product-database.parquet
REFRESH_INTERVAL_SECONDS=86400

# Optional: Server configuration  
PORT=8080
ENV=production

# Optional: DuckDB Performance Tuning
DUCKDB_MEMORY_LIMIT=4GB
DUCKDB_THREADS=4
DUCKDB_CHECKPOINT_THRESHOLD=1GB
DUCKDB_PRESERVE_INSERTION_ORDER=true
```

### Running in HTTP Mode

```bash
npm start
```

This will start an HTTP server on the configured port (default 8080) with:

- `/health` endpoint (no authentication required)
- `/mcp` endpoint (Bearer token authentication required)

## Available MCP Tools 🔧

### search_products_by_brand_and_name
Search for branded products by their brand and product name.

**Parameters:**
- `name` (string, required): Product name to search for
- `brand` (string, required): Brand name to search for  
- `limit` (number, optional): Maximum number of results (default: 3, max: 10)

### search_by_barcode
Search for a product by its barcode (UPC/EAN).

**Parameters:**
- `barcode` (string, required): The barcode (UPC/EAN) to search for

### search_products_by_brand_and_name_simplified
Search for branded products returning simplified nutrients for reduced token usage.

**Parameters:**
- `name` (string, required): Product name to search for
- `brand` (string, required): Brand name to search for
- `limit` (number, optional): Maximum number of results (default: 1, max: 10)

## Development 🛠️

### Scripts

- `npm run dev` - Start in development mode
- `npm run build` - Build the project
- `npm run start` - Start the production server
- `npm run test` - Run tests
- `npm run lint` - Run linting
- `npm run fetch-db` - Download the database

### Project Structure

```
src/
├── auth/           # Authentication (Bearer token)
├── cli/            # CLI argument parsing
├── config/         # Configuration management
├── database/       # DuckDB integration and query engine
├── dataset/        # Dataset management (download, caching)
├── logger/         # Structured logging
├── tools/          # MCP tool handlers
├── types/          # TypeScript type definitions
└── index.ts        # Main entry point
```

## Performance 🚀

The server is optimized for performance with:

- **DuckDB**: In-process analytical database optimized for OLAP workloads
- **Parquet Files**: Columnar storage format for efficient querying
- **Connection Pooling**: Reusable database connections
- **Caching**: Metadata and dataset caching
- **Optimized Queries**: Pre-computed text fields and efficient SQL

## Troubleshooting 🔧

### Common Issues

1. **Dataset Download Fails**: Ensure you have at least 4GB free disk space and stable internet connection
2. **Memory Issues**: Reduce `DUCKDB_MEMORY_LIMIT` if running on memory-constrained systems
3. **Permission Errors**: Ensure the data directory is writable by the process
4. **Authentication Failures**: Verify the `OPENFOODFACTS_MCP_TOKEN` matches between client and server

### Health Check

Monitor server health with the `/health` endpoint:

```bash
curl http://localhost:8080/health
```

## Contributing 🤝

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests
5. Submit a pull request

## License 📄

ISC License - see LICENSE file for details.

## Acknowledgments 🙏

- [OpenFoodFacts](https://openfoodfacts.org/) for the amazing food dataset
- [DuckDB](https://duckdb.org/) for the high-performance analytical database
- [Model Context Protocol](https://modelcontextprotocol.io/) for the MCP framework