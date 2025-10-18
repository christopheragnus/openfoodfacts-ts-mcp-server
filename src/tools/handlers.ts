import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { 
  CallToolRequestSchema, 
  ErrorCode, 
  McpError 
} from '@modelcontextprotocol/sdk/types.js';
import { QueryEngine } from '../database/query-engine';
import { Logger } from '../logger';
import {
  SearchProductsResponse,
  SearchBarcodeResponse,
  SearchProductsSimplifiedResponse,
  toSimplified
} from '../types/product';

/**
 * MCP tool handlers
 * Ported from Go implementation
 */
export class ToolHandlers {
  private queryEngine: QueryEngine;
  private logger: Logger;

  constructor(queryEngine: QueryEngine, logger: Logger) {
    this.queryEngine = queryEngine;
    this.logger = logger;
  }

  /**
   * Register all tools with the MCP server
   */
  registerTools(server: Server): void {
    // Search products by brand and name tool
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case 'search_products_by_brand_and_name':
            return await this.handleSearchProducts(args);
          
          case 'search_by_barcode':
            return await this.handleSearchByBarcode(args);
          
          case 'search_products_by_brand_and_name_simplified':
            return await this.handleSearchProductsSimplified(args);
          
          default:
            throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
        }
      } catch (error) {
        if (error instanceof McpError) {
          throw error;
        }
        
        this.logger.error('Error in tool execution', { 
          tool: name, 
          error: (error as Error).message 
        });
        
        throw new McpError(
          ErrorCode.InternalError,
          `Tool execution failed: ${(error as Error).message}`
        );
      }
    });
  }

  /**
   * Handle search_products_by_brand_and_name tool
   */
  private async handleSearchProducts(args: any): Promise<any> {
    this.logger.debug('handleSearchProducts: Starting tool call', { arguments: args });

    // Extract and validate arguments
    const name = this.requireString(args, 'name');
    const brand = this.requireString(args, 'brand');
    
    // Validate minimum lengths
    if (name.length < 1) {
      throw new McpError(ErrorCode.InvalidParams, 'Parameter \'name\' must be at least 1 character long');
    }
    if (brand.length < 1) {
      throw new McpError(ErrorCode.InvalidParams, 'Parameter \'brand\' must be at least 1 character long');
    }

    const limit = this.getNumber(args, 'limit', 3);
    const validatedLimit = Math.min(Math.max(limit, 1), 10);

    this.logger.debug('MCP SearchProductsByBrandAndName called', {
      name, brand, limit: validatedLimit
    });

    // Execute search
    const products = await this.queryEngine.searchProductsByBrandAndName(name, brand, validatedLimit);

    // Prepare structured response
    const response: SearchProductsResponse = {
      found: products.length > 0,
      count: products.length,
      products: products,
    };

    // Create fallback text for backwards compatibility
    const responseJSON = JSON.stringify(response, null, 2);

    this.logger.debug('handleSearchProducts: Returning structured result', {
      found: response.found,
      count: response.count,
      responseSize: responseJSON.length,
    });

    // Return both structured content and text fallback for maximum compatibility
    return {
      content: [
        {
          type: 'text',
          text: responseJSON,
        },
      ],
    };
  }

  /**
   * Handle search_by_barcode tool
   */
  private async handleSearchByBarcode(args: any): Promise<any> {
    this.logger.debug('handleSearchByBarcode: Starting tool call', { arguments: args });

    // Extract arguments
    const barcode = this.requireString(args, 'barcode');

    this.logger.debug('MCP SearchByBarcode called', { barcode });

    // Execute search
    const product = await this.queryEngine.searchByBarcode(barcode);

    // Prepare structured response
    const response: SearchBarcodeResponse = {
      found: product !== null,
      product: product || undefined,
    };

    // Create fallback text for backwards compatibility
    const responseJSON = JSON.stringify(response, null, 2);

    this.logger.debug('handleSearchByBarcode: Returning structured result', {
      found: response.found,
      hasProduct: !!product,
      responseSize: responseJSON.length,
    });

    // Return both structured content and text fallback for maximum compatibility
    return {
      content: [
        {
          type: 'text',
          text: responseJSON,
        },
      ],
    };
  }

  /**
   * Handle search_products_by_brand_and_name_simplified tool
   */
  private async handleSearchProductsSimplified(args: any): Promise<any> {
    this.logger.debug('handleSearchProductsSimplified: Starting tool call', { arguments: args });

    // Extract and validate arguments
    const name = this.requireString(args, 'name');
    const brand = this.requireString(args, 'brand');
    
    // Validate minimum lengths
    if (name.length < 1) {
      throw new McpError(ErrorCode.InvalidParams, 'Parameter \'name\' must be at least 1 character long');
    }
    if (brand.length < 1) {
      throw new McpError(ErrorCode.InvalidParams, 'Parameter \'brand\' must be at least 1 character long');
    }

    const limit = this.getNumber(args, 'limit', 1);
    const validatedLimit = Math.min(Math.max(limit, 1), 10);

    this.logger.debug('MCP SearchProductsByBrandAndNameSimplified called', {
      name, brand, limit: validatedLimit
    });

    // Execute search using existing query engine
    const products = await this.queryEngine.searchProductsByBrandAndName(name, brand, validatedLimit);

    // Convert to simplified products
    const simplifiedProducts = products.map(product => toSimplified(product));

    // Prepare structured response
    const response: SearchProductsSimplifiedResponse = {
      found: simplifiedProducts.length > 0,
      count: simplifiedProducts.length,
      products: simplifiedProducts,
    };

    // Create fallback text for backwards compatibility
    const responseJSON = JSON.stringify(response, null, 2);

    this.logger.debug('handleSearchProductsSimplified: Returning structured result', {
      found: response.found,
      count: response.count,
      responseSize: responseJSON.length,
    });

    // Return both structured content and text fallback for maximum compatibility
    return {
      content: [
        {
          type: 'text',
          text: responseJSON,
        },
      ],
    };
  }

  /**
   * Require a string parameter
   */
  private requireString(args: any, name: string): string {
    const value = args?.[name];
    if (typeof value !== 'string' || !value) {
      throw new McpError(ErrorCode.InvalidParams, `Missing required parameter '${name}'`);
    }
    return value;
  }

  /**
   * Get a number parameter with default
   */
  private getNumber(args: any, name: string, defaultValue: number): number {
    const value = args?.[name];
    if (typeof value === 'number') {
      return value;
    }
    if (typeof value === 'string') {
      const parsed = parseFloat(value);
      if (!isNaN(parsed)) {
        return parsed;
      }
    }
    return defaultValue;
  }

  /**
   * Handle tool call directly for HTTP mode
   */
  async handleCallTool(params: any): Promise<any> {
    const { name, arguments: args } = params;

    try {
      switch (name) {
        case 'search_products_by_brand_and_name':
          return await this.handleSearchProducts(args);
        
        case 'search_by_barcode':
          return await this.handleSearchByBarcode(args);
        
        case 'search_products_by_brand_and_name_simplified':
          return await this.handleSearchProductsSimplified(args);
        
        default:
          throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
      }
    } catch (error) {
      if (error instanceof McpError) {
        throw error;
      }
      
      this.logger.error('Error in tool execution', {
        tool: name,
        error: (error as Error).message
      });
      
      throw new McpError(
        ErrorCode.InternalError,
        `Tool execution failed: ${(error as Error).message}`
      );
    }
  }
}