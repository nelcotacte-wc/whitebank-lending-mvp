import { Logger } from '@nestjs/common';

interface RequestLike {
  method: string;
  originalUrl?: string;
  url: string;
  requestId?: string;
}

interface ResponseLike {
  statusCode: number;
  on(event: 'finish', listener: () => void): unknown;
}

const NS_PER_MS = 1_000_000n;

/**
 * Logs method, path, status, duration and request id as fields of one constant
 * message. Never bodies, headers or query strings, so passwords, tokens and
 * personal data cannot leak.
 */
export function createRequestLogger(): (request: RequestLike, response: ResponseLike, next: () => void) => void {
  const logger = new Logger('HTTP');
  return (request, response, next) => {
    const startedAt = process.hrtime.bigint();
    response.on('finish', () => {
      const path = (request.originalUrl ?? request.url).split('?')[0] ?? '/';
      const durationMs = Number((process.hrtime.bigint() - startedAt) / NS_PER_MS);
      logger.log({
        message: 'Request completed',
        method: request.method,
        path,
        status: response.statusCode,
        durationMs,
        requestId: request.requestId ?? 'unknown',
      });
    });
    next();
  };
}
