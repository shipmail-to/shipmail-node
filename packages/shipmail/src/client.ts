import { ConnectionError, mapErrorFromResponse, RateLimitError, ShipmailError } from "./errors.js";
import { Audiences } from "./resources/audiences.js";
import { Automations } from "./resources/automations.js";
import { BookingLinks } from "./resources/booking-links.js";
import { BookingPages } from "./resources/booking-pages.js";
import { BookingSettingsResource } from "./resources/booking-settings.js";
import { Bookings } from "./resources/bookings.js";
import { Calendar } from "./resources/calendar.js";
import { Capabilities } from "./resources/capabilities.js";
import { Customers } from "./resources/customers.js";
import { Docs } from "./resources/docs.js";
import { Domains } from "./resources/domains.js";
import { EventQueues } from "./resources/event-queues.js";
import { Files } from "./resources/files.js";
import { Mailboxes } from "./resources/mailboxes.js";
import { Members } from "./resources/members.js";
import { Messages } from "./resources/messages.js";
import { NewsletterFlows } from "./resources/newsletter-flows.js";
import { Newsletters } from "./resources/newsletters.js";
import { Organization } from "./resources/organization.js";
import { ReplyScans } from "./resources/reply-scans.js";
import { ScheduledMessages } from "./resources/scheduled-messages.js";
import { SmtpCredentials } from "./resources/smtp-credentials.js";
import { Status } from "./resources/status.js";
import { Suppressions } from "./resources/suppressions.js";
import { Templates } from "./resources/templates.js";
import { Threads } from "./resources/threads.js";
import { TransactionalDomains } from "./resources/transactional-domains.js";
import { TransactionalSenders } from "./resources/transactional-senders.js";
import { Webhooks } from "./resources/webhooks.js";
import type { ApiErrorBody, MethodOptions, ShipmailConfig } from "./types/common.js";
import { VERSION } from "./version.js";

const DEFAULT_BASE_URL = "https://shipmail.to/api/v1";
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_TIMEOUT = 30_000;
const MAX_RETRY_AFTER_MS = 60_000;

function parseRetryAfter(value: string | null): number | undefined {
  if (!value?.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  if (/^[+-]?[\d.]+$/.test(value.trim())) return undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function calculateBackoff(attempt: number, retryAfterMs?: number): number {
  if (retryAfterMs !== undefined && Number.isFinite(retryAfterMs) && retryAfterMs >= 0) {
    return retryAfterMs;
  }
  const base = Math.min(2 ** attempt * 500, 8000);
  const jitter = Math.random() * base * 0.5;
  return base + jitter;
}

function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function abort(): void {
      clearTimeout(timer);
      const reason: unknown = signal?.reason;
      reject(new ConnectionError(reason instanceof Error ? reason.message : "Request aborted"));
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, delay);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
  });
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const error = value.error;
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    typeof error.type === "string" &&
    "message" in error &&
    typeof error.message === "string"
  );
}

function rawBodyToBlobPart(rawBody: ArrayBuffer | Uint8Array): BlobPart {
  if (rawBody instanceof ArrayBuffer) return rawBody;
  const buffer = new ArrayBuffer(rawBody.byteLength);
  new Uint8Array(buffer).set(rawBody);
  return buffer;
}

// A list goes out as one comma-separated value.
export type QueryParams = Record<
  string,
  string | number | boolean | readonly (string | number)[] | undefined
>;

export type RequestOptions = {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown | undefined;
  readonly query?: QueryParams | undefined;
  readonly rawBody?: ArrayBuffer | Uint8Array | undefined;
  readonly contentType?: string | undefined;
  readonly methodOptions?: MethodOptions | undefined;
  /** Drops an `Idempotency-Key` from the default headers and the method options. */
  readonly omitIdempotencyKey?: boolean | undefined;
};

/**
 * Client for the Shipmail API. Handles authentication, retries, and resource access.
 */
export class ShipmailClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly timeout: number;
  // The timeout the caller configured, or null for the default. Upload parts use only this one.
  readonly configuredTimeout: number | null;
  private readonly fetchFn: typeof fetch;
  private readonly defaultHeaders: Record<string, string>;

  readonly audiences: Audiences;
  readonly automations: Automations;
  readonly bookingLinks: BookingLinks;
  readonly bookingPages: BookingPages;
  readonly bookings: Bookings;
  readonly bookingSettings: BookingSettingsResource;
  readonly capabilities: Capabilities;
  readonly calendar: Calendar;
  readonly customers: Customers;
  readonly docs: Docs;
  readonly domains: Domains;
  readonly eventQueues: EventQueues;
  readonly files: Files;
  readonly mailboxes: Mailboxes;
  readonly members: Members;
  readonly messages: Messages;
  readonly newsletterFlows: NewsletterFlows;
  readonly newsletters: Newsletters;
  readonly organization: Organization;
  readonly replyScans: ReplyScans;
  readonly scheduledMessages: ScheduledMessages;
  readonly smtpCredentials: SmtpCredentials;
  readonly suppressions: Suppressions;
  readonly templates: Templates;
  readonly threads: Threads;
  readonly transactionalDomains: TransactionalDomains;
  readonly transactionalSenders: TransactionalSenders;
  readonly webhooks: Webhooks;
  readonly status: Status;

  /**
   * Create a new Shipmail client.
   * @param config - API key string or full configuration object.
   */
  constructor(config: string | ShipmailConfig) {
    if (typeof config === "string") {
      this.apiKey = config;
      this.baseUrl = DEFAULT_BASE_URL;
      this.maxRetries = DEFAULT_MAX_RETRIES;
      this.timeout = DEFAULT_TIMEOUT;
      this.configuredTimeout = null;
      this.fetchFn = globalThis.fetch;
      this.defaultHeaders = {};
    } else {
      this.apiKey = config.apiKey;
      this.baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
      this.maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
      this.timeout = config.timeout ?? DEFAULT_TIMEOUT;
      this.configuredTimeout = config.timeout ?? null;
      this.fetchFn = config.fetch ?? globalThis.fetch;
      this.defaultHeaders = config.defaultHeaders ? { ...config.defaultHeaders } : {};
    }

    if (!Number.isSafeInteger(this.maxRetries) || this.maxRetries < 0) {
      throw new RangeError("maxRetries must be a non-negative safe integer");
    }

    this.audiences = new Audiences(this);
    this.automations = new Automations(this);
    this.bookingLinks = new BookingLinks(this);
    this.bookingPages = new BookingPages(this);
    this.bookings = new Bookings(this);
    this.bookingSettings = new BookingSettingsResource(this);
    this.capabilities = new Capabilities(this);
    this.calendar = new Calendar(this);
    this.customers = new Customers(this);
    this.docs = new Docs(this);
    this.domains = new Domains(this);
    this.eventQueues = new EventQueues(this);
    this.files = new Files(this);
    this.mailboxes = new Mailboxes(this);
    this.members = new Members(this);
    this.messages = new Messages(this);
    this.newsletterFlows = new NewsletterFlows(this);
    this.newsletters = new Newsletters(this);
    this.organization = new Organization(this);
    this.replyScans = new ReplyScans(this);
    this.scheduledMessages = new ScheduledMessages(this);
    this.smtpCredentials = new SmtpCredentials(this);
    this.suppressions = new Suppressions(this);
    this.templates = new Templates(this);
    this.threads = new Threads(this);
    this.transactionalDomains = new TransactionalDomains(this);
    this.transactionalSenders = new TransactionalSenders(this);
    this.webhooks = new Webhooks(this);
    this.status = new Status(this);
  }

  async request<T>(options: RequestOptions): Promise<T> {
    return this.requestWithParser(options, "application/json", async (response) => {
      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    });
  }

  async requestBytes(options: RequestOptions): Promise<Uint8Array> {
    return this.requestWithParser(options, "application/octet-stream", async (response) => {
      return new Uint8Array(await response.arrayBuffer());
    });
  }

  /**
   * Fetches a storage URL the API signed, such as a file download or an upload part. The API key is
   * never sent to it. The idle timer resets when fetch reads an upload chunk or returns a download
   * chunk. Progress inside a buffering fetch implementation is invisible. `undefined` uses the client's
   * timeout and `null` sets no limit.
   */
  async fetchExternal(
    url: string,
    init: {
      readonly method: string;
      readonly headers?: Readonly<Record<string, string>> | undefined;
      readonly body?: Uint8Array | undefined;
      readonly signal?: AbortSignal | undefined;
      readonly timeout?: number | null | undefined;
    },
  ): Promise<{ readonly ok: boolean; readonly status: number; readonly bytes: Uint8Array }> {
    const callerSignal = init.signal;
    const idleTimeout = init.timeout === undefined ? this.timeout : init.timeout;
    const controller = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const abort = (reason: unknown): void => {
      controller.abort(reason);
      reader?.cancel(reason).catch(() => undefined);
    };
    const onCallerAbort = (): void => abort(callerSignal?.reason);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const restartTimer = (): void => {
      if (idleTimeout === null) return;
      clearTimeout(timer);
      timer = setTimeout(
        () => abort(new DOMException("The storage transfer timed out", "TimeoutError")),
        idleTimeout,
      );
    };
    callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    try {
      callerSignal?.throwIfAborted();
      restartTimer();
      const headers = new Headers(init.headers);
      const data = init.body;
      const request: RequestInit & { duplex?: "half" } = {
        method: init.method,
        headers,
        signal: controller.signal,
      };
      if (data !== undefined && idleTimeout !== null && data.byteLength > 0) {
        headers.set("Content-Length", String(data.byteLength));
        request.duplex = "half";
        let offset = 0;
        request.body = new ReadableStream<Uint8Array>({
          pull(stream) {
            controller.signal.throwIfAborted();
            restartTimer();
            const chunk = data.subarray(offset, offset + 64 * 1024);
            offset += chunk.byteLength;
            stream.enqueue(chunk);
            if (offset === data.byteLength) stream.close();
          },
        });
      } else if (data !== undefined) {
        request.body = new Blob([rawBodyToBlobPart(data)]);
      }
      const response = await this.fetchFn(url, request);
      controller.signal.throwIfAborted();
      const chunks: Uint8Array[] = [];
      let length = 0;
      reader = response.body?.getReader();
      while (reader) {
        restartTimer();
        const { done, value } = await reader.read();
        controller.signal.throwIfAborted();
        if (done) break;
        chunks.push(value);
        length += value.byteLength;
      }
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { ok: response.ok, status: response.status, bytes };
    } catch (err) {
      throw new ConnectionError(err instanceof Error ? err.message : "Request failed");
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }
  }

  private async requestWithParser<T>(
    options: RequestOptions,
    accept: string,
    parseSuccess: (response: Response) => Promise<T>,
  ): Promise<T> {
    const url = this.buildUrl(options.path, options.query);
    let lastError: ShipmailError | undefined;
    const methodOpts = options.methodOptions;
    const headers = new Headers(this.defaultHeaders);
    if (this.apiKey) headers.set("Authorization", `Bearer ${this.apiKey}`);
    headers.set("User-Agent", `shipmail-node/${VERSION}`);
    headers.set("Accept", accept);
    for (const [name, value] of Object.entries(methodOpts?.headers ?? {})) headers.set(name, value);
    if (methodOpts?.idempotencyKey) headers.set("Idempotency-Key", methodOpts.idempotencyKey);
    if (options.omitIdempotencyKey) headers.delete("Idempotency-Key");
    let body: BodyInit | null = null;
    try {
      if (options.rawBody !== undefined) {
        headers.set("Content-Type", options.contentType ?? "application/octet-stream");
        body = new Blob([rawBodyToBlobPart(options.rawBody)]);
      } else if (options.body !== undefined) {
        headers.set("Content-Type", "application/json");
        body = JSON.stringify(options.body);
      }
    } catch (err) {
      throw new ConnectionError(err instanceof Error ? err.message : "Invalid request body");
    }

    const method = options.method.toUpperCase();
    const idempotencyKey = headers.get("Idempotency-Key");
    const canRetry =
      ["GET", "HEAD", "OPTIONS"].includes(method) ||
      (["POST", "PATCH", "PUT"].includes(method) && Boolean(idempotencyKey?.trim()));
    let retryAfterMs: number | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) {
        const delay = calculateBackoff(attempt - 1, retryAfterMs);
        await waitForRetry(delay, methodOpts?.signal);
      }

      const callerSignal = methodOpts?.signal;
      const timeoutSignal = AbortSignal.timeout(methodOpts?.timeout ?? this.timeout);
      const controller = new AbortController();
      const abort = (): void =>
        controller.abort(callerSignal?.aborted ? callerSignal.reason : timeoutSignal.reason);
      callerSignal?.addEventListener("abort", abort, { once: true });
      timeoutSignal.addEventListener("abort", abort, { once: true });
      try {
        let response: Response;
        try {
          callerSignal?.throwIfAborted();
          response = await this.fetchFn(url, {
            method: options.method,
            headers,
            body,
            signal: controller.signal,
          });
        } catch (err) {
          lastError = new ConnectionError(
            err instanceof Error ? err.message : "Request failed",
            !canRetry,
          );
          if (canRetry && !methodOpts?.signal?.aborted && attempt < this.maxRetries) {
            retryAfterMs = undefined;
            continue;
          }
          throw lastError;
        }

        if (response.ok) {
          return await parseSuccess(response);
        }

        let errorBody: unknown;
        try {
          errorBody = await response.json();
        } catch {
          errorBody = null;
        }

        const requestId = response.headers.get("x-request-id") ?? undefined;
        retryAfterMs = parseRetryAfter(response.headers.get("Retry-After"));
        const outcomeUnknown = response.status >= 500 && !canRetry;
        const retryAfter = retryAfterMs === undefined ? undefined : Math.ceil(retryAfterMs / 1000);
        if (isApiErrorBody(errorBody)) {
          lastError = mapErrorFromResponse(response.status, errorBody, requestId, {
            outcomeUnknown,
            retryAfter,
            canRetry,
          });
        } else {
          lastError = new ShipmailError(`Request failed with status ${response.status}`, {
            status: response.status,
            requestId,
            retryable: canRetry && isRetryableStatus(response.status),
            outcomeUnknown,
            retryAfter,
          });
        }

        if (retryAfterMs === undefined && lastError instanceof RateLimitError) {
          const seconds = lastError.retryAfter;
          if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0) {
            retryAfterMs = seconds * 1000;
          }
        }
        if (
          !canRetry ||
          !lastError.retryable ||
          attempt >= this.maxRetries ||
          (retryAfterMs !== undefined && retryAfterMs > MAX_RETRY_AFTER_MS)
        ) {
          throw lastError;
        }
      } finally {
        callerSignal?.removeEventListener("abort", abort);
        timeoutSignal.removeEventListener("abort", abort);
      }
    }

    throw lastError ?? new ShipmailError("Request failed after retries");
  }

  private buildUrl(path: string, query?: QueryParams): string {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, typeof value === "object" ? value.join(",") : String(value));
        }
      }
    }
    return url.toString();
  }
}
