import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ApiErrorBody } from '@sarfaesi/shared-types';
import type { Response } from 'express';
import type { AppRequest } from './auth-context.js';

/** Every error leaves the API in one shape, with the request id for support. */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<AppRequest>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') message = body;
      else if (body && typeof body === 'object') {
        const b = body as { message?: unknown; details?: unknown };
        message = Array.isArray(b.message)
          ? b.message.join('; ')
          : String(b.message ?? exception.message);
        details = b.details;
      }
    } else {
      // Never leak internals (SQL, stack traces) to clients.
      this.logger.error(exception instanceof Error ? exception.stack : String(exception), {
        requestId: req.requestId,
      });
    }

    const body: ApiErrorBody = {
      statusCode: status,
      error: HttpStatus[status] ?? 'Error',
      message,
      ...(details === undefined ? {} : { details }),
      ...(req.requestId ? { requestId: req.requestId } : {}),
    };
    res.status(status).json(body);
  }
}
