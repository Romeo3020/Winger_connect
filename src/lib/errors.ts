export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "INSUFFICIENT_STOCK"
  | "INVALID_STATE"
  | "PROVIDER_UNCONFIGURED"
  | "FILE_REJECTED"
  | "INTERNAL";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly details?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    status: number,
    options?: { fields?: Record<string, string>; details?: unknown },
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.fields = options?.fields;
    this.details = options?.details;
  }
}

export const errors = {
  validation: (message = "The submitted data is invalid.", fields?: Record<string, string>) =>
    new AppError("VALIDATION_FAILED", message, 422, { fields }),
  unauthenticated: (message = "Sign in to continue.") =>
    new AppError("UNAUTHENTICATED", message, 401),
  forbidden: (message = "You do not have permission to perform this action.") =>
    new AppError("FORBIDDEN", message, 403),
  notFound: (message = "The requested record was not found.") =>
    new AppError("NOT_FOUND", message, 404),
  conflict: (message = "That action conflicts with the current state.") =>
    new AppError("CONFLICT", message, 409),
  rateLimited: (message = "Too many attempts. Please wait and try again.") =>
    new AppError("RATE_LIMITED", message, 429),
  insufficientStock: (message = "There is not enough stock available.") =>
    new AppError("INSUFFICIENT_STOCK", message, 409),
  invalidState: (message = "That status change is not allowed from the current state.") =>
    new AppError("INVALID_STATE", message, 409),
  providerUnconfigured: (message = "This integration is not configured.") =>
    new AppError("PROVIDER_UNCONFIGURED", message, 503),
  fileRejected: (message = "That file is not accepted.") =>
    new AppError("FILE_REJECTED", message, 422),
  internal: (message = "Something went wrong.") =>
    new AppError("INTERNAL", message, 500),
};

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
