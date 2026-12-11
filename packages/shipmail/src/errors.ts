import type { ApiErrorBody, ErrorDetail, ErrorLimit, ErrorType } from "./types/common.js";

/** The `reason` values this SDK knows. A newer server may send others; they pass through. */
export const ERROR_RECOVERY_REASONS = [
  "owner_confirmation_required",
  "subscription_required",
  "trial_capacity",
  "purchased_capacity",
] as const;

/** What an organization owner can do in Shipmail to lift a refusal. */
export type ErrorRecovery = {
  readonly reason?: string | undefined;
  readonly actionUrl?: string | undefined;
};

export class ShipmailError extends Error {
  readonly status: number | undefined;
  readonly type: ErrorType | undefined;
  readonly requestId: string | undefined;
  /**
   * A stable code for this refusal, when the server gives one, such as
   * `external_send_requires_review` or `insufficient_scope`.
   */
  readonly code: string | undefined;
  readonly retryable: boolean;
  readonly outcomeUnknown: boolean;
  readonly retryAfter: number | undefined;
  /**
   * Why an organization owner must act, when they can lift this refusal in Shipmail. The error's
   * type and status stay what they were. See ERROR_RECOVERY_REASONS.
   */
  readonly reason: string | undefined;
  /**
   * The Shipmail page to send the owner to. Retry once the owner acted: a refused request stores
   * no response, so the same idempotency key runs the request again.
   */
  readonly actionUrl: string | undefined;
  /** The plan, trial or fixed limit that refused the request, when one did. */
  readonly limit: ErrorLimit | undefined;

  constructor(
    message: string,
    options?: {
      readonly status?: number | undefined;
      readonly type?: ErrorType | undefined;
      readonly requestId?: string | undefined;
      readonly code?: string | undefined;
      readonly retryable?: boolean | undefined;
      readonly outcomeUnknown?: boolean | undefined;
      readonly retryAfter?: number | undefined;
      readonly reason?: string | undefined;
      readonly actionUrl?: string | undefined;
      readonly limit?: ErrorLimit | undefined;
    },
  ) {
    super(
      options?.outcomeUnknown
        ? "Shipmail could not confirm the outcome. Check the original operation before submitting it again."
        : message,
    );
    this.name = "ShipmailError";
    this.status = options?.status;
    this.type = options?.type;
    this.requestId = options?.requestId;
    this.code = options?.code;
    this.retryable = options?.retryable ?? false;
    this.outcomeUnknown = options?.outcomeUnknown ?? false;
    this.retryAfter = options?.retryAfter;
    this.reason = options?.reason;
    this.actionUrl = options?.actionUrl;
    this.limit = options?.limit;
  }
}

export class AuthenticationError extends ShipmailError {
  constructor(message: string, requestId?: string, code?: string) {
    super(message, {
      status: 401,
      type: "authentication_error",
      requestId,
      code,
      retryable: false,
    });
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends ShipmailError {
  constructor(message: string, requestId?: string, recovery?: ErrorRecovery, code?: string) {
    super(message, {
      status: 403,
      type: "authorization_error",
      requestId,
      code,
      retryable: false,
      ...recovery,
    });
    this.name = "AuthorizationError";
  }
}

export class ValidationError extends ShipmailError {
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(
    message: string,
    options?: {
      readonly requestId?: string | undefined;
      readonly details?: readonly ErrorDetail[] | undefined;
      readonly code?: string | undefined;
      readonly reason?: string | undefined;
      readonly actionUrl?: string | undefined;
      /** The HTTP status the server answered with. Defaults to 422. */
      readonly status?: number | undefined;
    },
  ) {
    super(message, {
      status: options?.status ?? 422,
      type: "validation_error",
      requestId: options?.requestId,
      code: options?.code,
      retryable: false,
      reason: options?.reason,
      actionUrl: options?.actionUrl,
    });
    this.name = "ValidationError";
    this.details = options?.details;
  }
}

export class QuotaExceededError extends ShipmailError {
  /** Which limits refused the request, each with a stable `code`, when the server says. */
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(
    message: string,
    requestId?: string,
    recovery?: ErrorRecovery,
    limit?: ErrorLimit,
    details?: readonly ErrorDetail[],
    code?: string,
  ) {
    super(message, {
      status: 403,
      type: "quota_exceeded",
      requestId,
      code,
      retryable: false,
      ...recovery,
      limit,
    });
    this.name = "QuotaExceededError";
    this.details = details;
  }
}

export class NotFoundError extends ShipmailError {
  constructor(message: string, requestId?: string, code?: string) {
    super(message, { status: 404, type: "not_found", requestId, code, retryable: false });
    this.name = "NotFoundError";
  }
}

export class RateLimitError extends ShipmailError {
  /** Which limits refused the request, each with a stable `code`, when the server says. */
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(
    message: string,
    options?: {
      readonly requestId?: string | undefined;
      readonly retryAfter?: number | undefined;
      readonly canRetry?: boolean | undefined;
      readonly details?: readonly ErrorDetail[] | undefined;
      readonly code?: string | undefined;
    },
  ) {
    super(message, {
      status: 429,
      type: "rate_limit_error",
      requestId: options?.requestId,
      code: options?.code,
      retryable: options?.canRetry ?? true,
      retryAfter: options?.retryAfter,
    });
    this.name = "RateLimitError";
    this.details = options?.details;
  }
}

export class ConflictError extends ShipmailError {
  /**
   * Why the request conflicts, when the server says. For example, removing a suppression for an
   * address that only has a newsletter opt-out fails with `code: "consent_opt_out"`.
   */
  readonly details: readonly ErrorDetail[] | undefined;

  /**
   * @param status The HTTP status the server answered with. Defaults to 409; reusing an
   *   idempotency key with a different body answers 422.
   */
  constructor(
    message: string,
    requestId?: string,
    details?: readonly ErrorDetail[],
    status?: number,
    code?: string,
  ) {
    super(message, {
      status: status ?? 409,
      type: "conflict",
      requestId,
      code,
      retryable: false,
    });
    this.name = "ConflictError";
    this.details = details;
  }
}

export class InternalServerError extends ShipmailError {
  constructor(
    message: string,
    requestId?: string,
    options?: ServerErrorContext & { readonly status?: number; readonly code?: string | undefined },
  ) {
    super(message, {
      status: options?.status ?? 500,
      type: "internal_error",
      requestId,
      code: options?.code,
      ...serverErrorRetry(options),
    });
    this.name = "InternalServerError";
  }
}

/**
 * A send was interrupted and its outcome is not known.
 *
 * Never retried: the message this names may already have gone out, so a retry
 * can deliver it twice. `messageId` is the tracking message the attempt left
 * behind; read it, or quote it in support, before deciding what to send.
 */
export class ReconciliationRequiredError extends ShipmailError {
  readonly messageId: string | undefined;

  constructor(message: string, requestId?: string, messageId?: string, code?: string) {
    super(message, {
      status: 409,
      type: "reconciliation_required",
      requestId,
      code,
      retryable: false,
    });
    this.name = "ReconciliationRequiredError";
    this.messageId = messageId;
  }
}

export class ConnectionError extends ShipmailError {
  constructor(message: string, outcomeUnknown = false) {
    super(message, serverErrorRetry({ outcomeUnknown }));
    this.name = "ConnectionError";
  }
}

export class WebhookVerificationError extends ShipmailError {
  constructor(message: string) {
    super(message, { retryable: false });
    this.name = "WebhookVerificationError";
  }
}

function readErrorLimit(value: ErrorLimit | undefined): ErrorLimit | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    typeof value.resource !== "string" ||
    typeof value.used !== "number" ||
    typeof value.limit !== "number" ||
    typeof value.scope !== "string"
  ) {
    return undefined;
  }
  return { resource: value.resource, used: value.used, limit: value.limit, scope: value.scope };
}

type ServerErrorContext = {
  readonly canRetry?: boolean | undefined;
  readonly outcomeUnknown?: boolean;
  readonly retryAfter?: number | undefined;
};

function serverErrorRetry(context?: ServerErrorContext) {
  return {
    retryable: !context?.outcomeUnknown,
    outcomeUnknown: context?.outcomeUnknown,
    retryAfter: context?.retryAfter,
  };
}

export function mapErrorFromResponse(
  status: number,
  body: ApiErrorBody,
  requestId?: string,
  context?: ServerErrorContext,
): ShipmailError {
  const error = body.error;
  const rid = requestId ?? error.request_id;
  // Only well-formed strings are kept, so an older or unexpected body cannot set them.
  const recovery: ErrorRecovery = {
    reason: typeof error.reason === "string" ? error.reason : undefined,
    actionUrl: typeof error.action_url === "string" ? error.action_url : undefined,
  };
  const limit = readErrorLimit(error.limit);
  const code = typeof error.code === "string" ? error.code : undefined;

  if (context?.outcomeUnknown && error.type !== "internal_error") {
    return new ShipmailError(error.message, {
      status,
      requestId: rid,
      ...serverErrorRetry(context),
    });
  }

  switch (error.type) {
    case "authentication_error":
      return new AuthenticationError(error.message, rid, code);
    case "authorization_error":
      return new AuthorizationError(error.message, rid, recovery, code);
    case "quota_exceeded":
      return new QuotaExceededError(error.message, rid, recovery, limit, error.details, code);
    case "validation_error":
      return new ValidationError(error.message, {
        requestId: rid,
        details: error.details,
        code,
        ...recovery,
        status,
      });
    case "not_found":
      return new NotFoundError(error.message, rid, code);
    case "rate_limit_error":
      return new RateLimitError(error.message, {
        requestId: rid,
        retryAfter: context?.retryAfter ?? error.retry_after,
        canRetry: context?.canRetry,
        details: error.details,
        code,
      });
    case "conflict":
      return new ConflictError(error.message, rid, error.details, status, code);
    case "reconciliation_required":
      return new ReconciliationRequiredError(error.message, rid, error.message_id, code);
    case "internal_error":
      return new InternalServerError(error.message, rid, { ...context, status, code });
    default:
      return new ShipmailError(error.message, {
        status,
        type: error.type,
        requestId: rid,
        code,
        ...(status >= 500 ? serverErrorRetry(context) : {}),
        ...recovery,
        limit,
      });
  }
}
