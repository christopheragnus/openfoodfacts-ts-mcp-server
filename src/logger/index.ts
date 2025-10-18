import * as winston from 'winston';
import { Config, isDevelopment } from '../config';

/**
 * Logger interface for structured logging
 * Ported from Go implementation
 */
export interface Logger {
  debug(message: string, meta?: Record<string, any>): void;
  info(message: string, meta?: Record<string, any>): void;
  warn(message: string, meta?: Record<string, any>): void;
  error(message: string, meta?: Record<string, any>): void;
}

/**
 * Winston-based logger implementation
 */
export class WinstonLogger implements Logger {
  private logger: winston.Logger;

  constructor(config: Config, stdioMode: boolean = false) {
    const transports: winston.transport[] = [];

    if (stdioMode) {
      // In stdio mode, log to stderr to avoid interfering with MCP communication
      transports.push(
        new winston.transports.Console({
          stderrLevels: ['error', 'warn', 'info', 'debug'],
          format: winston.format.combine(
            winston.format.timestamp(),
            winston.format.errors({ stack: true }),
            winston.format.json(),
            winston.format.printf(({ timestamp, level, message, ...meta }) => {
              const logEntry = {
                timestamp,
                level,
                message,
                ...meta,
              };
              return JSON.stringify(logEntry);
            })
          ),
        })
      );
    } else {
      // In HTTP mode, use more readable formatting
      const logFormat = isDevelopment(config)
        ? winston.format.combine(
            winston.format.colorize(),
            winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
            winston.format.printf(({ timestamp, level, message, ...meta }) => {
              const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
              return `${timestamp} [${level}]: ${message}${metaStr}`;
            })
          )
        : winston.format.combine(
            winston.format.timestamp(),
            winston.format.errors({ stack: true }),
            winston.format.json()
          );

      transports.push(
        new winston.transports.Console({
          format: logFormat,
        })
      );
    }

    this.logger = winston.createLogger({
      level: isDevelopment(config) ? 'debug' : 'info',
      transports,
      silent: process.env.NODE_ENV === 'test',
    });
  }

  debug(message: string, meta?: Record<string, any>): void {
    this.logger.debug(message, meta);
  }

  info(message: string, meta?: Record<string, any>): void {
    this.logger.info(message, meta);
  }

  warn(message: string, meta?: Record<string, any>): void {
    this.logger.warn(message, meta);
  }

  error(message: string, meta?: Record<string, any>): void {
    this.logger.error(message, meta);
  }
}

/**
 * Create a new logger instance
 */
export function createLogger(config: Config, stdioMode: boolean = false): Logger {
  return new WinstonLogger(config, stdioMode);
}

/**
 * Create a logger for development mode (text-based)
 */
export function createTextLogger(): Logger {
  const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.printf(({ timestamp, level, message, ...meta }) => {
        const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
        return `${message}${metaStr}`;
      })
    ),
    transports: [
      new winston.transports.Console({
        stderrLevels: ['error', 'warn'],
      }),
    ],
  });

  return {
    debug: (message: string, meta?: Record<string, any>) => logger.debug(message, meta),
    info: (message: string, meta?: Record<string, any>) => logger.info(message, meta),
    warn: (message: string, meta?: Record<string, any>) => logger.warn(message, meta),
    error: (message: string, meta?: Record<string, any>) => logger.error(message, meta),
  };
}

/**
 * Default logger instance for fallback
 */
export const defaultLogger = {
  debug: (message: string, meta?: Record<string, any>) => {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(`[DEBUG] ${message}`, meta || '');
    }
  },
  info: (message: string, meta?: Record<string, any>) => {
    console.info(`[INFO] ${message}`, meta || '');
  },
  warn: (message: string, meta?: Record<string, any>) => {
    console.warn(`[WARN] ${message}`, meta || '');
  },
  error: (message: string, meta?: Record<string, any>) => {
    console.error(`[ERROR] ${message}`, meta || '');
  },
};