import { DuckDBConnectionPool, createDuckDBConnectionPool } from './duckdb';
import { Config } from '../config';
import { Logger } from '../logger';
import { Product } from '../types/product';
import * as fs from 'fs-extra';

/**
 * Query engine interface
 * Ported from Go implementation
 */
export interface QueryEngine {
  searchProductsByBrandAndName(name: string, brand: string, limit: number): Promise<Product[]>;
  searchByBarcode(barcode: string): Promise<Product | null>;
  testConnection(): Promise<void>;
  healthCheck(): Promise<void>;
  close(): void;
}

/**
 * DuckDB query engine implementation
 */
export class DuckDBQueryEngine implements QueryEngine {
  private connectionPool: DuckDBConnectionPool;
  private parquetPath: string;
  private logger: Logger;

  constructor(parquetPath: string, _config: Config, logger: Logger, connectionPool: DuckDBConnectionPool) {
    this.parquetPath = parquetPath;
    this.logger = logger;
    this.connectionPool = connectionPool;
  }

  /**
   * Search products by brand and name
   */
  async searchProductsByBrandAndName(name: string, brand: string, limit: number): Promise<Product[]> {
    const startTime = Date.now();
    this.logger.debug('SearchProductsByBrandAndName starting', { name, brand, limit });

    // Log parquet file path and check if it exists
    this.logger.info('Parquet file path', { parquetPath: this.parquetPath });
    const fs = require('fs-extra');
    const pathExists = await fs.pathExists(this.parquetPath);
    this.logger.info('Parquet file exists', { exists: pathExists, path: this.parquetPath });
    
    if (!pathExists) {
      this.logger.error('Parquet file does not exist!', { path: this.parquetPath });
      return [];
    }

    const connection = await this.connectionPool.getConnection();
    try {
      const query = this.buildSearchQuery(name, brand);
      const params = this.buildSearchParams(name, brand, limit);
      
      this.logger.debug('Executing search query', { query, params });
      const rows = await connection.query(query, ...params);
      
      this.logger.info('Query returned rows', { rowCount: rows.length });
      
      // Log detailed row data for debugging
      if (rows.length > 0) {
        rows.forEach((row, index) => {
          this.logger.info(`Row ${index} data`, {
            rowKeys: Object.keys(row),
            rowValues: Object.values(row),
            fullRow: row
          });
        });
      } else {
        this.logger.warn('No rows returned from query');
      }
      
      const products = this.parseProductRows(rows);
      
      const duration = Date.now() - startTime;
      this.logger.info('SearchProductsByBrandAndName completed', {
        count: products.length,
        durationMs: duration
      });
      
      return products;
    } finally {
      this.connectionPool.releaseConnection(connection);
    }
  }

  /**
   * Search for a product by barcode
   */
  async searchByBarcode(barcode: string): Promise<Product | null> {
    const startTime = Date.now();
    this.logger.debug('SearchByBarcode starting', { barcode });

    const connection = await this.connectionPool.getConnection();
    try {
      const query = `
        SELECT 
          code, 
          COALESCE(
            (SELECT list_extract(list_filter(product_name, x -> x.lang = 'en'), 1).text),
            CAST(product_name AS VARCHAR)
          ) as product_name_text,
          CAST(brands AS VARCHAR) as brands_text,
          CAST(nutriments AS VARCHAR) as nutriments_json,
          link,
          CAST(ingredients AS VARCHAR) as ingredients_json,
          serving_quantity,
          product_quantity_unit,
          serving_size
        FROM read_parquet(?)
        WHERE code = ?
        LIMIT 1`;

      const rows = await connection.query(query, this.parquetPath, barcode);
      
      if (rows.length === 0) {
        this.logger.debug('No product found for barcode', { barcode, duration: Date.now() - startTime });
        return null;
      }

      const products = this.parseProductRows(rows);
      const product = products[0] || null;
      
      const duration = Date.now() - startTime;
      this.logger.info('SearchByBarcode completed', { found: !!product, duration });
      
      return product;
    } finally {
      this.connectionPool.releaseConnection(connection);
    }
  }

  /**
   * Test the database connection and parquet file access
   */
  async testConnection(): Promise<void> {
    const connection = await this.connectionPool.getConnection();
    try {
      await connection.testConnection();
      
      // Test parquet file access
      const query = `SELECT 1 FROM read_parquet(?) LIMIT 1`;
      await connection.queryRow(query, this.parquetPath);
      
      this.logger.info('Connection and parquet file test passed');
    } finally {
      this.connectionPool.releaseConnection(connection);
    }
  }

  /**
   * Perform a lightweight health check
   */
  async healthCheck(): Promise<void> {
    // Check if parquet file exists
    if (!await fs.pathExists(this.parquetPath)) {
      throw new Error(`Parquet file not accessible: ${this.parquetPath}`);
    }

    const connection = await this.connectionPool.getConnection();
    try {
      // Test basic database connectivity
      await connection.queryRow('SELECT 1');
      this.logger.debug('Health check completed');
    } finally {
      this.connectionPool.releaseConnection(connection);
    }
  }

  /**
   * Close the query engine and connection pool
   */
  close(): void {
    this.connectionPool.close();
  }

  /**
   * Build the search query based on provided parameters
   */
  private buildSearchQuery(name: string, brand: string): string {
    if (name && brand) {
      // Most specific case - use CTE to pre-compute text fields once
      return `
        WITH extracted AS (
          SELECT 
            code,
            COALESCE(
              (SELECT list_extract(list_filter(product_name, x -> x.lang = 'en'), 1).text),
              CAST(product_name AS VARCHAR)
            ) as product_name_text,
            CAST(brands AS VARCHAR) as brands_text,
            CAST(nutriments AS VARCHAR) as nutriments_json,
            link,
            CAST(ingredients AS VARCHAR) as ingredients_json,
            serving_quantity,
            product_quantity_unit,
            serving_size
          FROM read_parquet(?)
          WHERE brands IS NOT NULL 
            AND CAST(brands AS VARCHAR) ILIKE ?
        )
        SELECT * FROM extracted 
        WHERE product_name_text IS NOT NULL 
          AND product_name_text ILIKE ?
        ORDER BY length(product_name_text)
        LIMIT ?`;
    } else if (brand) {
      // Brand only - optimized for single filter
      return `
        SELECT 
          code, 
          COALESCE(
            (SELECT list_extract(list_filter(product_name, x -> x.lang = 'en'), 1).text),
            CAST(product_name AS VARCHAR)
          ) as product_name_text,
          CAST(brands AS VARCHAR) as brands_text,
          CAST(nutriments AS VARCHAR) as nutriments_json,
          link,
          CAST(ingredients AS VARCHAR) as ingredients_json,
          serving_quantity,
          product_quantity_unit,
          serving_size
        FROM read_parquet(?)
        WHERE brands IS NOT NULL 
          AND CAST(brands AS VARCHAR) ILIKE ?
        ORDER BY code
        LIMIT ?`;
    } else if (name) {
      // Name only - avoid duplicate complex expression evaluation
      return `
        WITH product_names AS (
          SELECT 
            code,
            COALESCE(
              (SELECT list_extract(list_filter(product_name, x -> x.lang = 'en'), 1).text),
              CAST(product_name AS VARCHAR)
            ) as product_name_text,
            CAST(brands AS VARCHAR) as brands_text,
            CAST(nutriments AS VARCHAR) as nutriments_json,
            link,
            CAST(ingredients AS VARCHAR) as ingredients_json,
            serving_quantity,
            product_quantity_unit,
            serving_size
          FROM read_parquet(?)
          WHERE product_name IS NOT NULL
        )
        SELECT * FROM product_names
        WHERE product_name_text ILIKE ?
        ORDER BY length(product_name_text)
        LIMIT ?`;
    } else {
      // No filters - simple select with basic optimization
      return `
        SELECT 
          code, 
          COALESCE(
            (SELECT list_extract(list_filter(product_name, x -> x.lang = 'en'), 1).text),
            CAST(product_name AS VARCHAR)
          ) as product_name_text,
          CAST(brands AS VARCHAR) as brands_text,
          CAST(nutriments AS VARCHAR) as nutriments_json,
          link,
          CAST(ingredients AS VARCHAR) as ingredients_json,
          serving_quantity,
          product_quantity_unit,
          serving_size
        FROM read_parquet(?)
        WHERE product_name IS NOT NULL
        ORDER BY code
        LIMIT ?`;
    }
  }

  /**
   * Build parameters for the search query
   */
  private buildSearchParams(name: string, brand: string, limit: number): any[] {
    const params: any[] = [this.parquetPath];
    
    if (name && brand) {
      params.push(`%${brand}%`, `%${name}%`, limit);
    } else if (brand) {
      params.push(`%${brand}%`, limit);
    } else if (name) {
      params.push(`%${name}%`, limit);
    } else {
      params.push(limit);
    }
    
    return params;
  }

  /**
   * Parse database rows into Product objects
   */
  private parseProductRows(rows: any[]): Product[] {
    const products: Product[] = [];
    
    this.logger.debug('Parsing product rows', { rowCount: rows.length });
    
    for (const row of rows) {
      try {
        // DuckDB returns rows as arrays, so we need to map by index
        // Based on our query structure:
        // 0: code, 1: product_name_text, 2: brands_text, 3: nutriments_json,
        // 4: link, 5: ingredients_json, 6: serving_quantity, 7: product_quantity_unit, 8: serving_size
        
        const code = Array.isArray(row) ? row[0] : row.code;
        const product_name = Array.isArray(row) ? row[1] : row.product_name_text;
        const brands = Array.isArray(row) ? row[2] : row.brands_text;
        const nutriments_json = Array.isArray(row) ? row[3] : row.nutriments_json;
        const link = Array.isArray(row) ? row[4] : row.link;
        const ingredients_json = Array.isArray(row) ? row[5] : row.ingredients_json;
        const serving_quantity = Array.isArray(row) ? row[6] : row.serving_quantity;
        const product_quantity_unit = Array.isArray(row) ? row[7] : row.product_quantity_unit;
        const serving_size = Array.isArray(row) ? row[8] : row.serving_size;
        
        this.logger.info('Parsed row values from DuckDB', {
          isArray: Array.isArray(row),
          code,
          product_name,
          brands,
          hasNutriments: !!nutriments_json,
          link,
          serving_quantity,
          product_quantity_unit,
          serving_size
        });
        
        const product: Product = {
          code: code || '',
          product_name: product_name || '',
          brands: brands || '',
          nutriments: this.parseNutrimentsJSON(nutriments_json),
          link: link || '',
          serving_quantity_unit: product_quantity_unit || '',
          serving_size: serving_size || '',
        };

        // Handle serving_quantity which can be string, number, or null
        if (serving_quantity) {
          try {
            product.serving_quantity = JSON.parse(serving_quantity);
          } catch {
            product.serving_quantity = serving_quantity;
          }
        }

        // Parse ingredients if they exist
        if (ingredients_json) {
          try {
            product.ingredients = JSON.parse(ingredients_json);
          } catch {
            product.ingredients = ingredients_json;
          }
        }

        this.logger.info('Final parsed product', {
          code: product.code,
          product_name: product.product_name,
          brands: product.brands,
          nutrimentsCount: Object.keys(product.nutriments).length,
          nutrimentsKeys: Object.keys(product.nutriments),
          serving_quantity_unit: product.serving_quantity_unit,
          serving_size: product.serving_size,
          link: product.link
        });

        products.push(product);
      } catch (error) {
        this.logger.warn('Failed to parse product row', { row, error: (error as Error).message });
      }
    }

    this.logger.info('Finished parsing product rows', {
      inputRowCount: rows.length,
      outputProductCount: products.length
    });

    return products;
  }

  /**
   * Parse nutriments JSON data with comprehensive error handling
   */
  private parseNutrimentsJSON(nutrimentsStr: string): Record<string, any> {
    if (!nutrimentsStr) {
      return {};
    }

    try {
      // Convert Python-like format to valid JSON
      const jsonStr = this.convertPythonListToJSON(nutrimentsStr);
      
      // Parse as array first since OpenFoodFacts stores it as an array of nutrient objects
      const nutrimentsArray = JSON.parse(jsonStr);
      
      // Convert array to map keyed by nutrient name
      const nutrientsMap: Record<string, any> = {};
      for (const nutrient of nutrimentsArray) {
        if (nutrient.name && nutrient.name !== '') {
          nutrientsMap[nutrient.name] = nutrient;
        }
      }
      
      return nutrientsMap;
    } catch (error) {
      this.logger.debug('Failed to parse nutriments JSON', { 
        error: (error as Error).message,
        nutrimentsStr: nutrimentsStr.substring(0, 100) + '...'
      });
      return {};
    }
  }

  /**
   * Convert Python-like list format to valid JSON
   */
  private convertPythonListToJSON(pythonStr: string): string {
    if (!pythonStr) {
      return '[]';
    }

    // First replace single quotes with double quotes
    let jsonStr = pythonStr.replace(/'/g, '"');

    // Replace None/NULL with null
    jsonStr = jsonStr.replace(/\bNone\b/g, 'null')
                    .replace(/\bNULL\b/g, 'null')
                    .replace(/\bnull\b/g, 'null');

    // Handle unquoted string values using regex
    const re = /: ([a-zA-Z%][a-zA-Z0-9\-_%\s]*)([ ,}\]])/g;
    jsonStr = jsonStr.replace(re, (_match, value, suffix) => {
      if (value === 'null') {
        return ': ' + value + suffix;
      }
      return ': "' + value.trim() + '"' + suffix;
    });

    return jsonStr;
  }
}

/**
 * Create a new query engine
 */
export async function createQueryEngine(
  parquetPath: string, 
  config: Config, 
  logger: Logger
): Promise<QueryEngine> {
  const connectionPool = await createDuckDBConnectionPool(config, logger);
  return new DuckDBQueryEngine(parquetPath, config, logger, connectionPool);
}