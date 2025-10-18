import { IncomingMessage, ServerResponse } from 'http';

/**
 * Bearer token authentication handler
 * Ported from Go implementation
 */
export class BearerTokenAuth {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  /**
   * Validate Bearer token from Authorization header
   */
  isAuthorized(req: IncomingMessage): boolean {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return false;
    }

    const bearerPrefix = 'Bearer ';
    if (!authHeader.startsWith(bearerPrefix)) {
      return false;
    }

    const token = authHeader.substring(bearerPrefix.length);
    if (!token) {
      return false;
    }

    return token === this.token;
  }

  /**
   * Set standard WWW-Authenticate header for Bearer auth
   */
  setUnauthorizedHeaders(res: ServerResponse): void {
    res.setHeader('WWW-Authenticate', 'Bearer');
  }
}

/**
 * Create a new Bearer token authenticator
 */
export function createBearerTokenAuth(token: string): BearerTokenAuth {
  return new BearerTokenAuth(token);
}