#!/usr/bin/env node

import { createHash } from "node:crypto";
import { constants, existsSync, realpathSync } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { cwd as processCwd, env as processEnv, exit, stderr, stdout } from "node:process";
import { fileURLToPath } from "node:url";

import {
  type AddSubscriberParams,
  type AutomationDefinition,
  type AutomationStatus,
  BOOKING_LINK_STATUSES,
  BOOKING_PAGE_FOLLOW_UP_MINUTES,
  BOOKING_PAGE_QUESTION_TYPES,
  BOOKING_PAGE_REMINDER_MINUTES,
  type BookingLinkRange,
  type BookingPageDateOverride,
  type BookingPageQuestionInput,
  type BookingPageTimeInterval,
  type BookingPageWeeklyInterval,
  type CalendarAvailabilityParams,
  CONFERENCING_PROVIDER_IDS,
  type ConferencingProviderId,
  ConflictError,
  type CreateBookingLinkParams,
  type CreateBookingPageParams,
  type CreateCalendarEventParams,
  type CreateMailboxAppPasswordParams,
  type CreateNewsletterParams,
  type CreateTemplateParams,
  type DomainHealth,
  type DomainHealthProvider,
  type DraftAttachmentSelection,
  type EmailCopy,
  type EmailRecipientInput,
  type HeldMessage,
  INBOX_THREAD_ATTENTION_STATES,
  type InboxKeyword,
  type InviteMemberParams,
  isHeldMessage,
  isMessageBatchItemError,
  type ListCalendarEventsParams,
  type ListDeliveriesParams,
  type ListInboxMessagesParams,
  type ListMessagesParams,
  type ListSubscribersParams,
  MAX_MESSAGE_BATCH_SIZE,
  type MergeFields,
  type Message,
  type MessageBatch,
  NEWSLETTER_RECIPIENT_REASONS,
  NEWSLETTER_RECIPIENT_STATUSES,
  type NewsletterAssetContentType,
  type NewsletterAssetUpload,
  type NewsletterBlock,
  type NewsletterDesign,
  type NewsletterDesignPresetId,
  type NewsletterFlowVersion,
  type NewsletterImageView,
  type NewsletterPreviewImage,
  type NewsletterStartingPointKind,
  type PreviewNewsletterParams,
  QuotaExceededError,
  RateLimitError,
  ReconciliationRequiredError,
  type Reminder,
  type ReplyToMessageParams,
  type SaveNewsletterFlowEmailParams,
  type SegmentDefinition,
  type SendMessageParams,
  ShipmailClient,
  type ShipmailConfig,
  ShipmailError,
  type UnsubscribeScope,
  type UpdateAudienceFeedParams,
  type UpdateAutomationParams,
  type UpdateBookingLinkParams,
  type UpdateBookingPageParams,
  type UpdateCalendarEventParams,
  type UpdateInboxThreadAttentionParams,
  type UpdateMailboxDeliveryRoutingParams,
  type UpdateNewsletterAuthorParams,
  type UpdateNewsletterParams,
  type UpdateNewsletterWebsiteParams,
  type UpdateScheduledMessageParams,
  type UpdateTemplateParams,
  type UpdateWebhookParams,
  type UpdateWelcomeStepParams,
  type UpsertCustomerParams,
  ValidationError,
  WEBHOOK_EVENT_TYPES,
  type WebhookEventType,
} from "shipmail";
import { contentTypeForFilename } from "shipmail/node";
import { z } from "zod";

import {
  type CredentialStore,
  defaultCredentialStore,
  runCommand,
  type StoredLogin,
} from "./credentials";
import { automationSchema, blockSchema, segmentSchema, websiteChangesSchema } from "./json-input";
import { isJsonObject, isMessageMetadata, isVerificationCode } from "./message-input";
import {
  login,
  LOGIN_TIMEOUT_MS,
  OAuthError,
  openInBrowser,
  refreshLogin,
  revokeToken,
} from "./oauth";
import { installSkills, type SkillInstallResult } from "./skills";
import { VERSION as CLI_VERSION } from "./version";

type Output = {
  write(chunk: string): void;
};

type CliEnv = Record<string, string | undefined>;

type RunCliOptions = {
  readonly env?: CliEnv | undefined;
  readonly stdout?: Output | undefined;
  readonly stderr?: Output | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly credentialStore?: CredentialStore | undefined;
  readonly openBrowser?: ((url: string) => void) | undefined;
  readonly loginTimeoutMs?: number | undefined;
  readonly cwd?: string | undefined;
  readonly homeDir?: string | undefined;
};

type Credential =
  | { readonly kind: "api-key"; readonly token: string }
  | { readonly kind: "oauth"; readonly token: string; readonly organizationId: string | undefined };

type ParsedArgs = {
  readonly positional: readonly string[];
  readonly options: Readonly<Record<string, string | boolean | readonly string[]>>;
};

const DEFAULT_BASE_URL = "https://shipmail.to/api/v1";
const ALLOWED_BASE_URL_HOSTS: readonly string[] = ["shipmail.to"];
const RAW_REQUEST_TIMEOUT_MS = 30_000;
const WEBHOOK_EVENT_TYPE_SET = new Set<string>(WEBHOOK_EVENT_TYPES);
const INBOX_FOLDER_ROLES = [
  "inbox",
  "starred",
  "sent",
  "drafts",
  "archive",
  "junk",
  "trash",
] as const satisfies readonly NonNullable<ListInboxMessagesParams["folder_role"]>[];
const INBOX_KEYWORDS = [
  "$flagged",
  "$seen",
  "$draft",
  "$answered",
  "$forwarded",
] as const satisfies readonly InboxKeyword[];
const MOVE_TARGET_ROLES = ["inbox", "archive", "junk", "trash"] as const;
const REPLY_MODES = ["reply", "reply_all"] as const;

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

class CliHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(`Request failed with status ${status}`);
    this.name = "CliHttpError";
  }
}

function parseCliArgs(argv: readonly string[]): ParsedArgs {
  const positional: string[] = [];
  const options: Record<string, string | boolean | string[]> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) break;
    if (token === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }

    if (!token.startsWith("--") || token === "--") {
      positional.push(token);
      continue;
    }

    const raw = token.slice(2);
    const inlineIndex = raw.indexOf("=");
    const key = inlineIndex >= 0 ? raw.slice(0, inlineIndex) : raw;
    const inlineValue = inlineIndex >= 0 ? raw.slice(inlineIndex + 1) : undefined;
    const next = argv[i + 1];
    let value: string | boolean;

    if (inlineValue !== undefined) {
      value = inlineValue;
    } else if (next !== undefined && !next.startsWith("--")) {
      value = next;
      i += 1;
    } else {
      value = true;
    }

    const existing = options[key];
    if (existing === undefined) {
      options[key] = value;
    } else if (Array.isArray(existing)) {
      options[key] = [...existing, String(value)];
    } else {
      options[key] = [String(existing), String(value)];
    }
  }

  return { positional, options };
}

function optionValue(
  options: ParsedArgs["options"],
  key: string,
): string | boolean | readonly string[] | undefined {
  return options[key];
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value);
}

function getString(options: ParsedArgs["options"], key: string): string | undefined {
  const value = optionValue(options, key);
  if (value === undefined) return undefined;
  if (isStringArray(value)) return value.at(-1);
  if (typeof value === "boolean") return value ? "true" : "false";
  return value;
}

function getRequiredString(options: ParsedArgs["options"], key: string): string {
  const value = getString(options, key);
  if (!value) throw new CliUsageError(`Missing --${key}.`);
  return value;
}

function getNumber(options: ParsedArgs["options"], key: string): number | undefined {
  const value = getString(options, key);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) throw new CliUsageError(`--${key} must be an integer.`);
  return parsed;
}

function getBoolean(options: ParsedArgs["options"], key: string): boolean | undefined {
  const value = optionValue(options, key);
  if (value === undefined) return undefined;
  const raw = isStringArray(value) ? value.at(-1) : value;
  if (raw === true) return true;
  if (raw === false) return false;
  if (raw === "true" || raw === "1" || raw === "yes") return true;
  if (raw === "false" || raw === "0" || raw === "no") return false;
  throw new CliUsageError(`--${key} must be true or false.`);
}

function cancelIfRepliedParam(options: ParsedArgs["options"]): {
  readonly cancel_if_replied?: boolean;
} {
  const value = getBoolean(options, "cancel-if-replied");
  return value === undefined ? {} : { cancel_if_replied: value };
}

function draftSignatureParam(options: ParsedArgs["options"]): { add_signature?: boolean } {
  const value = getBoolean(options, "add-signature");
  return value === undefined ? {} : { add_signature: value };
}

function quoteHistoryParam(options: ParsedArgs["options"]): { quote_history?: boolean } {
  const quoteHistory = getBoolean(options, "quote-history");
  return quoteHistory === undefined ? {} : { quote_history: quoteHistory };
}

function skipAutomatedParam(options: ParsedArgs["options"]): { readonly skip_automated?: boolean } {
  const value = getBoolean(options, "skip-automated");
  return value === undefined ? {} : { skip_automated: value };
}

function draftAttachmentsParam(
  options: ParsedArgs["options"],
  attachedIds: readonly string[] = [],
): {
  readonly attachments?: readonly DraftAttachmentSelection[];
} {
  const keep = getStringList(options, "keep-attachment");
  const staged = [...getStringList(options, "staged-attachment-id"), ...attachedIds];
  const clear = getBoolean(options, "clear-attachments") === true;
  if (clear && (keep.length > 0 || staged.length > 0)) {
    throw new CliUsageError("--clear-attachments cannot be combined with other file options.");
  }
  if (!clear && keep.length === 0 && staged.length === 0) return {};
  return {
    attachments: [
      ...keep.map((id) => ({ id })),
      ...staged.map((stagedId) => ({ staged_attachment_id: stagedId })),
    ],
  };
}

const INLINE_ATTACHMENT_BYTES = 7 * 1024 * 1024;

type AttachFile = {
  readonly filename: string;
  readonly contentType: string;
  readonly data: Buffer;
};

async function readAttachFiles(options: ParsedArgs["options"]): Promise<readonly AttachFile[]> {
  const value = optionValue(options, "attach");
  if (value === undefined) return [];
  const paths = isStringArray(value) ? value : [value];
  return Promise.all(
    paths.map(async (path) => {
      if (typeof path !== "string" || path === "true") {
        throw new CliUsageError("--attach needs a file path.");
      }
      const filename = basename(path);
      return {
        filename,
        contentType: contentTypeForFilename(filename),
        data: await readFile(realpathSync(path)),
      };
    }),
  );
}

async function stageAttachFiles(
  client: ShipmailClient,
  mailboxId: string,
  files: readonly AttachFile[],
): Promise<readonly string[]> {
  const ids: string[] = [];
  for (const file of files) {
    const staged = await client.mailboxes.stageAttachment(mailboxId, {
      filename: file.filename,
      data: file.data,
      content_type: file.contentType,
    });
    ids.push(staged.id);
  }
  return ids;
}

async function stageAttachOption(
  client: ShipmailClient,
  mailboxId: string | (() => Promise<string>),
  options: ParsedArgs["options"],
): Promise<readonly string[]> {
  const files = await readAttachFiles(options);
  if (files.length === 0) return [];
  if (getBoolean(options, "clear-attachments") === true) {
    throw new CliUsageError("--clear-attachments cannot be combined with other file options.");
  }
  return stageAttachFiles(
    client,
    typeof mailboxId === "string" ? mailboxId : await mailboxId(),
    files,
  );
}

function withStagedIds(
  options: ParsedArgs["options"],
  attachedIds: readonly string[],
): { readonly staged_attachment_ids?: readonly string[] } {
  const ids = [...getStringList(options, "staged-attachment-id"), ...attachedIds];
  return ids.length > 0 ? { staged_attachment_ids: ids } : {};
}

async function attachToSend<
  T extends { readonly staged_attachment_ids?: readonly string[] | undefined },
>(
  client: ShipmailClient,
  params: T,
  options: ParsedArgs["options"],
  resolveMailboxId: () => string | undefined | Promise<string | undefined>,
): Promise<T & Pick<ReplyToMessageParams, "attachments" | "staged_attachment_ids">> {
  const files = await readAttachFiles(options);
  if (files.length === 0) return params;
  const total = files.reduce((sum, file) => sum + file.data.byteLength, 0);
  if (!params.staged_attachment_ids?.length && total <= INLINE_ATTACHMENT_BYTES) {
    return {
      ...params,
      attachments: files.map((file) => ({
        filename: file.filename,
        content: file.data.toString("base64"),
        content_type: file.contentType,
      })),
    };
  }
  const mailboxId = await resolveMailboxId();
  if (!mailboxId) {
    throw new CliUsageError(
      params.staged_attachment_ids?.length
        ? "--attach with --staged-attachment-id stages the files, which needs --mailbox-id."
        : "Files over 7 MB in total are staged, which needs --mailbox-id. A transactional sender takes inline files only, up to 10 MB per email with encoding.",
    );
  }
  return {
    ...params,
    staged_attachment_ids: [
      ...(params.staged_attachment_ids ?? []),
      ...(await stageAttachFiles(client, mailboxId, files)),
    ],
  };
}

function splitValues(value: string | boolean): readonly string[] {
  if (typeof value === "boolean") return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function getStringList(options: ParsedArgs["options"], key: string): readonly string[] {
  const value = optionValue(options, key);
  if (value === undefined) return [];
  if (isStringArray(value)) return value.flatMap(splitValues);
  return splitValues(value);
}

function getKeyValues(
  options: ParsedArgs["options"],
  key: string,
): Record<string, string> | undefined {
  const value = optionValue(options, key);
  if (value === undefined) return undefined;
  const entries = isStringArray(value) ? value : [value];
  const result: Record<string, string> = {};
  for (const entry of entries) {
    const index = typeof entry === "string" ? entry.indexOf("=") : -1;
    if (typeof entry !== "string" || index <= 0) {
      throw new CliUsageError(`--${key} must use key=value format.`);
    }
    result[entry.slice(0, index).trim()] = entry.slice(index + 1);
  }
  return result;
}

function validateBaseUrl(rawValue: string, allowInsecure: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(rawValue);
  } catch {
    throw new CliUsageError(`Base URL is not a valid URL: ${rawValue}`);
  }
  const normalized = parsed.toString().replace(/\/+$/, "");
  if (allowInsecure) return normalized;
  if (parsed.protocol !== "https:") {
    throw new CliUsageError(
      "Base URL must use https. Set SHIPMAIL_ALLOW_INSECURE_BASE_URL=1 for development.",
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_BASE_URL_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
    throw new CliUsageError(
      `Base URL host "${host}" is not allowed. Set SHIPMAIL_ALLOW_INSECURE_BASE_URL=1 for development.`,
    );
  }
  return normalized;
}

function apiKey(parsed: ParsedArgs, env: CliEnv): string | undefined {
  return getString(parsed.options, "api-key") ?? env["SHIPMAIL_API_KEY"];
}

function baseUrl(parsed: ParsedArgs, env: CliEnv): string {
  const raw = getString(parsed.options, "base-url") ?? env["SHIPMAIL_BASE_URL"];
  if (!raw) return DEFAULT_BASE_URL;
  return validateBaseUrl(raw, env["SHIPMAIL_ALLOW_INSECURE_BASE_URL"] === "1");
}

const REFRESH_MARGIN_MS = 60_000;

function cliEnv(options: RunCliOptions): CliEnv {
  return options.env ?? processEnv;
}

async function credentialStore(options: RunCliOptions): Promise<CredentialStore> {
  if (options.credentialStore) return options.credentialStore;
  const errOut = options.stderr ?? stderr;
  return defaultCredentialStore({
    env: cliEnv(options),
    platform: process.platform,
    run: runCommand,
    notice: (message) => errOut.write(`${message}\n`),
  });
}

function isFresh(login: StoredLogin): boolean {
  return login.expiresAt - Date.now() > REFRESH_MARGIN_MS;
}

function sameGeneration(a: StoredLogin, b: StoredLogin): boolean {
  return a.accessToken === b.accessToken && a.refreshToken === b.refreshToken;
}

async function freshLogin(
  stored: StoredLogin,
  store: CredentialStore,
  fetchFn: typeof fetch,
): Promise<StoredLogin> {
  if (isFresh(stored)) return stored;
  return store.withLock(async () => {
    const current = await store.read(stored.baseUrl);
    if (!current) throw new Error("You were signed out. Run shipmail login.");
    if (isFresh(current)) return current;
    try {
      const refreshed = await refreshLogin(current, fetchFn);
      const latest = await store.read(stored.baseUrl);
      if (latest && sameGeneration(latest, current)) await store.write(refreshed);
      return refreshed;
    } catch (err) {
      if (!(err instanceof OAuthError) || err.code !== "invalid_grant") throw err;
      const latest = await store.read(stored.baseUrl);
      if (latest && !sameGeneration(latest, current)) {
        if (isFresh(latest)) return latest;
        throw new Error(
          "Your Shipmail login changed while it was refreshing. Run the command again.",
          { cause: err },
        );
      }
      if (latest) await store.delete(stored.baseUrl);
      throw new Error("Your Shipmail login has expired or was revoked. Run shipmail login.", {
        cause: err,
      });
    }
  });
}

async function resolveCredential(parsed: ParsedArgs, options: RunCliOptions): Promise<Credential> {
  const env = cliEnv(options);
  const key = apiKey(parsed, env);
  if (key) return { kind: "api-key", token: key };

  const store = await credentialStore(options);
  const stored = await store.read(baseUrl(parsed, env));
  if (!stored) {
    throw new CliUsageError(
      "Not signed in. Run shipmail login, set SHIPMAIL_API_KEY, or pass --api-key sm_live_...",
    );
  }
  const current = await freshLogin(stored, store, options.fetch ?? fetch);
  return {
    kind: "oauth",
    token: current.accessToken,
    organizationId:
      getString(parsed.options, "organization") ??
      env["SHIPMAIL_ORGANIZATION"] ??
      current.organizationId,
  };
}

function organizationHeader(credential: Credential): Record<string, string> {
  return credential.kind === "oauth" && credential.organizationId
    ? { "X-Shipmail-Organization": credential.organizationId }
    : {};
}

async function createClient(
  parsed: ParsedArgs,
  options: RunCliOptions,
  scope: "organization" | "credential" = "organization",
): Promise<ShipmailClient> {
  const env = cliEnv(options);
  const credential = await resolveCredential(parsed, options);
  const config: ShipmailConfig = {
    apiKey: credential.token,
    baseUrl: baseUrl(parsed, env),
    defaultHeaders: scope === "organization" ? organizationHeader(credential) : {},
    ...(options.fetch ? { fetch: options.fetch } : {}),
  };
  return new ShipmailClient(config);
}

async function runLogin(parsed: ParsedArgs, options: RunCliOptions, out: Output): Promise<void> {
  const env = cliEnv(options);
  const errOut = options.stderr ?? stderr;
  const base = baseUrl(parsed, env);
  const noBrowser = getBoolean(parsed.options, "no-browser") ?? false;
  const stored = await login({
    baseUrl: base,
    fetch: options.fetch ?? fetch,
    store: await credentialStore(options),
    openBrowser: noBrowser ? null : (options.openBrowser ?? openInBrowser),
    print: (line) => errOut.write(`${line}\n`),
    timeoutMs: options.loginTimeoutMs ?? LOGIN_TIMEOUT_MS,
    organizationId: getString(parsed.options, "organization"),
  });
  const organization = stored.organizationId
    ? ` Default organization: ${stored.organizationId}.`
    : "";
  out.write(`Signed in to ${new URL(base).origin}.${organization}\n`);
}

const SKILL_STATUS_LABELS = {
  installed: "Installed",
  updated: "Updated",
  unchanged: "Up to date",
} as const satisfies Readonly<Record<SkillInstallResult["status"], string>>;

async function runSkills(parsed: ParsedArgs, options: RunCliOptions, out: Output): Promise<void> {
  if (parsed.positional[1] !== "install") throw new CliUsageError("Unknown skills command.");
  const global = getBoolean(parsed.options, "global") ?? false;
  const root = global ? (options.homeDir ?? homedir()) : (options.cwd ?? processCwd());
  const results = await installSkills({ root, fetch: options.fetch ?? fetch });
  for (const result of results)
    out.write(`${SKILL_STATUS_LABELS[result.status]}: ${result.path}\n`);
  out.write(
    global
      ? "Every Claude Code, Codex and Cursor session on this computer can now use Shipmail.\n"
      : "Claude Code, Codex and Cursor can now use Shipmail in this project. Commit the files to share them.\n",
  );
}

async function runLogout(parsed: ParsedArgs, options: RunCliOptions, out: Output): Promise<void> {
  const env = cliEnv(options);
  const errOut = options.stderr ?? stderr;
  const base = baseUrl(parsed, env);
  const origin = new URL(base).origin;
  const store = await credentialStore(options);
  const signedOut = await store.withLock(async () => {
    const stored = await store.read(base);
    if (!stored) return false;
    if (stored.revocationEndpoint && stored.refreshToken) {
      try {
        await revokeToken(
          stored.revocationEndpoint,
          stored.clientId,
          stored.refreshToken,
          options.fetch ?? fetch,
        );
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        errOut.write(`Could not revoke the login at the server: ${reason}\n`);
      }
    }
    const latest = await store.read(base);
    if (latest && !sameGeneration(latest, stored)) {
      throw new Error("A new login was saved while signing out. Run shipmail logout again.");
    }
    try {
      await store.delete(base);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${reason} The login is still saved on this computer.`, { cause: err });
    }
    return true;
  });
  out.write(signedOut ? `Signed out of ${origin}.\n` : `Not signed in to ${origin}.\n`);
}

function writeJson(out: Output, value: unknown): void {
  out.write(`${JSON.stringify(value, null, 2)}\n`);
}

function writeSendResult(
  out: Output,
  result: Message | HeldMessage,
  options: ParsedArgs["options"],
): void {
  if (isHeldMessage(result) && getBoolean(options, "json") !== true) {
    out.write(
      `Held for review: saved as draft ${result.draft_id}. Outside recipients: ${result.external_recipients.join(", ")}\n`,
    );
    return;
  }
  writeJson(out, result);
}

function writeBatchResult(out: Output, batch: MessageBatch, options: ParsedArgs["options"]): void {
  if (getBoolean(options, "json") === true) {
    writeJson(out, batch);
    return;
  }
  out.write(`Batch ${batch.batch_id}: ${batch.data.length} items\n`);
  for (const [index, item] of batch.data.entries()) {
    if (isMessageBatchItemError(item)) {
      out.write(`${index} refused ${item.status} ${item.error.type}: ${item.error.message}\n`);
    } else if (isHeldMessage(item)) {
      out.write(
        `${index} held for review, not sent: draft ${item.draft_id}. Outside recipients: ${item.external_recipients.join(", ")}\n`,
      );
    } else {
      out.write(`${index} ${item.status} ${item.id}\n`);
    }
  }
}

async function readBatchMessages(value: string | undefined): Promise<unknown[]> {
  const parsed = await readJsonInput(value);
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_MESSAGE_BATCH_SIZE) {
    throw new CliUsageError(
      `--messages must be a JSON array of 1 to ${MAX_MESSAGE_BATCH_SIZE} messages send bodies.`,
    );
  }
  for (const [index, item] of parsed.entries()) {
    if (
      !isJsonObject(item) ||
      !Array.isArray(item["to"]) ||
      !(typeof item["subject"] === "string" || isJsonObject(item["template"]))
    ) {
      throw new CliUsageError(
        `--messages[${index}] must be a messages send body with "to" and "subject" or "template".`,
      );
    }
  }
  return parsed;
}

function assertJsonShape<T>(
  schema: z.ZodType<T>,
  input: unknown,
  flag: string,
  help: string,
): asserts input is T {
  const result = schema.safeParse(input);
  if (result.success) return;
  const parts = result.error.issues[0]?.path ?? [];
  const path = parts
    .map((part) => (typeof part === "number" ? "[" + part + "]" : "." + String(part)))
    .join("");
  if (parts.length > 1 && parts.at(-1) !== "type") {
    throw new CliUsageError("Invalid or missing value at " + flag + path + ".");
  }
  throw new CliUsageError(help + " Check " + flag + path + ".");
}

async function readJsonInput(value: string | undefined): Promise<unknown> {
  if (value === undefined) return undefined;
  const raw = value.startsWith("@") ? await readFile(value.slice(1), "utf8") : value;
  try {
    return JSON.parse(raw);
  } catch {
    throw new CliUsageError("Value must be valid JSON or @path/to/file.json.");
  }
}

async function readTextInput(value: string | undefined): Promise<string | undefined> {
  if (value === undefined) return undefined;
  if (value.startsWith("@")) return readFile(value.slice(1), "utf8");
  return value;
}

async function readNewsletterBlocks(
  value: string | undefined,
): Promise<readonly NewsletterBlock[]> {
  const parsed = await readJsonInput(value);
  if (!Array.isArray(parsed)) {
    throw new CliUsageError("--blocks must be a JSON array of newsletter blocks.");
  }
  if (parsed.length === 0) {
    throw new CliUsageError("--blocks must include at least one block.");
  }
  assertJsonShape(
    z.array(blockSchema),
    parsed,
    "--blocks",
    "Every --blocks item must be an object whose type is one of " +
      blockSchema.options.map((block) => block.shape.type.value).join(", ") +
      ".",
  );
  return parsed;
}

async function readNewsletterMarkdown(options: ParsedArgs["options"]): Promise<string | undefined> {
  const input = getString(options, "markdown");
  if (input === undefined) return undefined;
  const markdown = await readTextInput(input);
  if (getString(options, "blocks") !== undefined || getString(options, "body-html") !== undefined) {
    throw new CliUsageError("Use only one of --blocks, --body-html, or --markdown.");
  }
  return markdown;
}

function parseArchiveVisibility(
  options: ParsedArgs["options"],
): CreateNewsletterParams["archive_visibility"] | undefined {
  const value = getString(options, "archive-visibility");
  if (value === undefined) return undefined;
  if (value === "private" || value === "public") return value;
  throw new CliUsageError("--archive-visibility must be private or public.");
}

function parsePublishTarget(
  options: ParsedArgs["options"],
  key = "publish-target",
): CreateNewsletterParams["publish_target"] | undefined {
  const value = getString(options, key);
  if (value === undefined) return undefined;
  if (value === "email_and_website" || value === "email" || value === "website") return value;
  throw new CliUsageError(`--${key} must be email_and_website, email or website.`);
}

function parseStylingMode(
  options: ParsedArgs["options"],
): CreateNewsletterParams["styling_mode"] | undefined {
  const value = getString(options, "styling-mode");
  if (value === undefined) return undefined;
  if (value === "styled" || value === "plain") return value;
  throw new CliUsageError("--styling-mode must be styled or plain.");
}

function parseWelcomeCondition(
  options: ParsedArgs["options"],
): UpdateWelcomeStepParams["condition"] {
  const value = getString(options, "condition");
  if (value === undefined) return undefined;
  if (value === "everyone") return null;
  if (value === "clicked" || value === "not_clicked") return value;
  throw new CliUsageError("--condition must be clicked, not_clicked or everyone.");
}

async function segmentDefinition(value: string | undefined): Promise<SegmentDefinition> {
  const parsed = await readJsonInput(value);
  assertJsonShape(
    segmentSchema,
    parsed,
    "--definition",
    '--definition must be a JSON object with match ("all" or "any") and a non-empty rules array.',
  );
  return parsed;
}

const EMAIL_COPY_LOCALES = ["en", "fr", "es"] as const;

function isEmailCopy(value: unknown): value is EmailCopy {
  if (!isJsonObject(value)) return false;
  for (const key in value) {
    if (!EMAIL_COPY_LOCALES.some((locale) => locale === key)) return false;
    const entry = value[key];
    if (
      !isJsonObject(entry) ||
      typeof entry["subject"] !== "string" ||
      typeof entry["message"] !== "string"
    ) {
      return false;
    }
  }
  return true;
}

async function emailCopyOption(
  options: ParsedArgs["options"],
  name: string,
): Promise<EmailCopy | null | undefined> {
  const value = getString(options, name);
  if (value === undefined) return undefined;
  const parsed = await readJsonInput(value);
  if (parsed === null) return null;
  if (!isEmailCopy(parsed)) {
    throw new CliUsageError(
      `--${name} must be null or a JSON object keyed by en, fr or es, each with a subject and a message.`,
    );
  }
  return parsed;
}

async function automationDefinition(value: string | undefined): Promise<AutomationDefinition> {
  const parsed = await readJsonInput(value);
  assertJsonShape(
    automationSchema,
    parsed,
    "--definition",
    "--definition must be a JSON object with trigger, conditions, actions, mode (draft or send) and scope { mailbox_ids, calendar_addresses }.",
  );
  return parsed;
}

function automationStatus(options: ParsedArgs["options"]): AutomationStatus | undefined {
  const value = getString(options, "status");
  if (value === undefined) return undefined;
  if (value === "active" || value === "paused" || value === "disabled") return value;
  throw new CliUsageError("--status must be active, paused, or disabled.");
}

async function newsletterCreateParams(
  options: ParsedArgs["options"],
): Promise<CreateNewsletterParams> {
  const audience_id = getRequiredString(options, "audience-id");
  const sender_identity_id = getRequiredString(options, "sender-identity-id");
  const name = getRequiredString(options, "name");
  const subject = getRequiredString(options, "subject");

  const blocksInput = getString(options, "blocks");
  const bodyHtmlInput = getString(options, "body-html");
  const bodyTextInput = getString(options, "body-text");

  const blocks = blocksInput ? await readNewsletterBlocks(blocksInput) : undefined;
  const body_html = bodyHtmlInput ? await readTextInput(bodyHtmlInput) : undefined;
  const body_text = bodyTextInput ? await readTextInput(bodyTextInput) : undefined;
  const content_markdown = await readNewsletterMarkdown(options);

  if (!blocks?.length && !body_html?.trim() && !body_text?.trim() && !content_markdown?.trim()) {
    throw new CliUsageError(
      "Provide at least one of --blocks, --body-html, --body-text, or --markdown.",
    );
  }

  const send_window_hours = getNumber(options, "send-window-hours");
  const archive_visibility = parseArchiveVisibility(options);
  const publish_target = parsePublishTarget(options);
  const feed_entry_url = getString(options, "feed-entry-url");
  const styling_mode = parseStylingMode(options);
  const track_engagement = getBoolean(options, "track-engagement");
  const add_utm_tags = getBoolean(options, "add-utm-tags");
  const view_in_browser = getBoolean(options, "view-in-browser");
  const preview_text = getString(options, "preview-text");
  const subjectTest = subjectTestParams(options);

  return {
    audience_id,
    sender_identity_id,
    name,
    subject,
    ...(preview_text !== undefined ? { preview_text } : {}),
    ...(blocks ? { blocks } : {}),
    ...(content_markdown !== undefined ? { content_markdown } : {}),
    ...(body_html !== undefined ? { body_html } : {}),
    ...(body_text !== undefined ? { body_text } : {}),
    ...(send_window_hours !== undefined ? { send_window_hours } : {}),
    ...(archive_visibility !== undefined ? { archive_visibility } : {}),
    ...(publish_target !== undefined ? { publish_target } : {}),
    ...(feed_entry_url !== undefined ? { feed_entry_url } : {}),
    ...(styling_mode !== undefined ? { styling_mode } : {}),
    ...(track_engagement !== undefined ? { track_engagement } : {}),
    ...(add_utm_tags !== undefined ? { add_utm_tags } : {}),
    ...(view_in_browser !== undefined ? { view_in_browser } : {}),
    ...subjectTest,
    ...topicsParams(options),
    ...authorParam(options),
  };
}

function authorParam(options: ParsedArgs["options"]): { readonly author_id?: string | null } {
  const author_id = getNullableString(options, "author-id");
  return author_id === undefined ? {} : { author_id };
}

function topicsParams(options: ParsedArgs["options"]): { readonly topics?: readonly string[] } {
  const given = optionValue(options, "topics") !== undefined;
  const clear = getBoolean(options, "clear-topics") === true;
  if (given && clear) throw new CliUsageError("Use either --topics or --clear-topics.");
  if (clear) return { topics: [] };
  if (!given) return {};
  const topics = getStringList(options, "topics");
  if (topics.length === 0) {
    throw new CliUsageError(
      "--topics needs at least one topic. Use --clear-topics to remove them.",
    );
  }
  return { topics };
}

function subjectTestParams(options: ParsedArgs["options"]): {
  readonly subject_b?: string | null;
  readonly subject_test_percent?: number;
  readonly subject_test_hours?: number;
} {
  const subject_b = getString(options, "subject-b");
  const clear = getBoolean(options, "clear-subject-b") === true;
  if (subject_b !== undefined && clear) {
    throw new CliUsageError("Use either --subject-b or --clear-subject-b.");
  }
  const subject_test_percent = getNumber(options, "subject-test-percent");
  const subject_test_hours = getNumber(options, "subject-test-hours");
  return {
    ...(subject_b !== undefined ? { subject_b } : {}),
    ...(clear ? { subject_b: null } : {}),
    ...(subject_test_percent !== undefined ? { subject_test_percent } : {}),
    ...(subject_test_hours !== undefined ? { subject_test_hours } : {}),
  };
}

async function newsletterUpdateParams(
  options: ParsedArgs["options"],
): Promise<UpdateNewsletterParams> {
  const audience_id = getString(options, "audience-id");
  const sender_identity_id = getString(options, "sender-identity-id");
  const name = getString(options, "name");
  const subject = getString(options, "subject");
  const preview_text = getString(options, "preview-text");
  const send_window_hours = getNumber(options, "send-window-hours");
  const archive_visibility = parseArchiveVisibility(options);
  const publish_target = parsePublishTarget(options);
  const feed_entry_url = getString(options, "feed-entry-url");
  const styling_mode = parseStylingMode(options);
  const track_engagement = getBoolean(options, "track-engagement");
  const add_utm_tags = getBoolean(options, "add-utm-tags");
  const view_in_browser = getBoolean(options, "view-in-browser");

  const blocksInput = getString(options, "blocks");
  const bodyHtmlInput = getString(options, "body-html");
  const bodyTextInput = getString(options, "body-text");

  const blocks = blocksInput ? await readNewsletterBlocks(blocksInput) : undefined;
  const body_html = bodyHtmlInput ? await readTextInput(bodyHtmlInput) : undefined;
  const body_text = bodyTextInput ? await readTextInput(bodyTextInput) : undefined;
  const content_markdown = await readNewsletterMarkdown(options);

  const params: UpdateNewsletterParams = {
    ...(audience_id ? { audience_id } : {}),
    ...(sender_identity_id ? { sender_identity_id } : {}),
    ...(name ? { name } : {}),
    ...(subject ? { subject } : {}),
    ...(preview_text !== undefined ? { preview_text } : {}),
    ...(blocks ? { blocks } : {}),
    ...(content_markdown !== undefined ? { content_markdown } : {}),
    ...(body_html !== undefined ? { body_html } : {}),
    ...(body_text !== undefined ? { body_text } : {}),
    ...(send_window_hours !== undefined ? { send_window_hours } : {}),
    ...(archive_visibility !== undefined ? { archive_visibility } : {}),
    ...(publish_target !== undefined ? { publish_target } : {}),
    ...(feed_entry_url !== undefined ? { feed_entry_url } : {}),
    ...(styling_mode !== undefined ? { styling_mode } : {}),
    ...(track_engagement !== undefined ? { track_engagement } : {}),
    ...(add_utm_tags !== undefined ? { add_utm_tags } : {}),
    ...(view_in_browser !== undefined ? { view_in_browser } : {}),
    ...subjectTestParams(options),
    ...topicsParams(options),
    ...authorParam(options),
  };

  if (Object.keys(params).length === 0) {
    throw new CliUsageError("Provide at least one field to update.");
  }

  return params;
}

function apiPath(rawPath: string | undefined): string {
  if (!rawPath) throw new CliUsageError("Missing API path.");
  if (!rawPath.startsWith("/")) throw new CliUsageError("API path must start with '/'.");
  return rawPath;
}

function parseHeaders(values: readonly string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const value of values) {
    const index = value.indexOf(":");
    if (index <= 0) throw new CliUsageError("--header must use 'Name: value' format.");
    headers[value.slice(0, index).trim()] = value.slice(index + 1).trim();
  }
  return headers;
}

async function rawApiRequest(
  parsed: ParsedArgs,
  runOptions: RunCliOptions,
  method: string,
  path: string,
  body: unknown,
  authRequired: boolean,
): Promise<Response> {
  const env = runOptions.env ?? processEnv;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...parseHeaders(getStringList(parsed.options, "header")),
  };

  if (authRequired) {
    const credential = await resolveCredential(parsed, runOptions);
    headers["Authorization"] = `Bearer ${credential.token}`;
    Object.assign(headers, organizationHeader(credential));
  } else {
    const key = apiKey(parsed, env);
    if (key) headers["Authorization"] = `Bearer ${key}`;
  }

  let requestBody: BodyInit | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(body);
  }

  const response = await (runOptions.fetch ?? fetch)(`${baseUrl(parsed, env)}${path}`, {
    method,
    headers,
    body: requestBody,
    signal: AbortSignal.timeout(RAW_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const contentType = response.headers.get("content-type") ?? "";
    const errorBody = contentType.includes("application/json")
      ? await response.json().catch(() => null)
      : await response.text().catch(() => "");
    throw new CliHttpError(response.status, errorBody);
  }

  return response;
}

async function runDocsSearch(
  parsed: ParsedArgs,
  options: RunCliOptions,
  out: Output,
): Promise<void> {
  if (parsed.positional[1] !== "search") {
    throw new CliUsageError('Use shipmail docs search "<query>".');
  }
  const q = requirePositional(parsed.positional, 2, "query");
  const limit = getNumber(parsed.options, "limit");
  const client = await createClient(parsed, options);
  const result = await client.docs.search({ q, ...(limit !== undefined ? { limit } : {}) });
  if (getBoolean(parsed.options, "json")) {
    writeJson(out, result);
    return;
  }
  if (result.data.length === 0) {
    out.write("No matching docs.\n");
  }
  for (const { title, heading, url } of result.data) {
    out.write(`${title}${heading ? ` · ${heading}` : ""}\n${url}\n`);
  }
}

async function writeRawResponse(
  parsed: ParsedArgs,
  io: { stdout: Output },
  response: Response,
): Promise<void> {
  const outputPath = getString(parsed.options, "output");
  if (outputPath) {
    await writeFile(outputPath, Buffer.from(await response.arrayBuffer()));
    io.stdout.write(`${outputPath}\n`);
    return;
  }

  if (response.status === 204) {
    writeJson(io.stdout, { ok: true, status: response.status });
    return;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    writeJson(io.stdout, await response.json());
    return;
  }

  io.stdout.write(`${await response.text()}\n`);
}

function usage(): string {
  return `shipmail-cli v${CLI_VERSION}

Usage:
  shipmail login [--no-browser] [--organization org_...]
  shipmail logout
  shipmail status
  shipmail docs search "<query>" [--limit 1-10] [--json]
  shipmail skills install [--global]  (adds the Shipmail skill for Claude Code, Codex and Cursor)
  shipmail capabilities
  shipmail organization list  (organizations this credential reaches, with your role)
  shipmail organization access
  shipmail organization get
  shipmail organization update --default-timezone Europe/Paris|none
  shipmail organization ai-settings get
  shipmail organization ai-settings update --models-enabled true|false
  shipmail api <METHOD> <PATH> [--data JSON|@file] [--output file]
  shipmail automations list
  shipmail automations create --name "Daily brief" --definition JSON|@file [--idempotency-key key]
  shipmail automations get <id>
  shipmail automations update <id> [--name "..."] [--definition JSON|@file] [--status active|paused|disabled] [--idempotency-key key]
  shipmail automations run <id> [--idempotency-key key]
  shipmail automations test <id> --mailbox-id mbx --message-id eml  (dry run on one stored message; needs messages:read too)
  shipmail domains list [--limit 25] [--cursor cur]
  shipmail domains search <keyword>
  shipmail domains create <name>
  shipmail domains get <id>
  shipmail domains upload-logo <id> <file>
  shipmail domains remove-logo <id>
  shipmail domains update <id> [--public-name "Example"] [--catch-all-mailbox-id <id>|none]
  shipmail domains dns-records <id>
  shipmail domains health <id> [--json]
  shipmail domains verify <id>
  shipmail domains delete <id>
  shipmail mailboxes list [--domain-id dom] [--limit 25] [--cursor cur]
  shipmail mailboxes create --domain-id dom --address hello (--password value | --password-file path | --generate-password) [--display-name "Hello"]
  shipmail mailboxes get <id>
  shipmail mailboxes update <id> [--display-name "Ops"] [--agent-security-hold true|false]
  shipmail mailboxes suspend <id>
  shipmail mailboxes resume <id>
  shipmail mailboxes export <id>
  shipmail mailboxes export-status <id> <export-id>
  shipmail mailboxes import-resume <id> <import-id>
  shipmail mailboxes import-restore <id> <import-id> --file-id impf_...
  shipmail mailboxes import-stop-sync <id> <import-id>
  shipmail mailboxes app-passwords list <id>
  shipmail mailboxes app-passwords create <id> --name "Desktop mail" [--expires-at 2026-10-01T00:00:00Z|none] [--allowed-cidr 203.0.113.0/24]
  shipmail mailboxes app-passwords revoke <id> <app-password-id>
  shipmail mailboxes folders <id>
  shipmail mailboxes identities <id>
  shipmail mailboxes rules <id>
  shipmail mailboxes aliases <id>
  shipmail mailboxes alias-add <id> --address sales [--domain-id dom] [--idempotency-key key]
  shipmail mailboxes alias-remove <id> <alias-id>
  shipmail mailboxes forwarding <id>
  shipmail mailboxes forwarding-add <id> --destination owner@example.com [--sender newsletter@example.com] [--recipient support@example.com] [--rules-only] [--skip-automated true|false]
  shipmail mailboxes forwarding-remove <id> <forwarding-id>
  shipmail mailboxes delivery-routing <id>
  shipmail mailboxes delivery-routing-set <id> --mode keep|fixed|round-robin [--destination-mailbox-id mbx_...] [--fallback-mailbox-id mbx_...]
  shipmail mailboxes prepare-attachment-upload <id> <file> [--filename name] [--content-type type]
  shipmail mailboxes stage-attachment <id> <file> [--filename name] [--content-type type]
  shipmail mailboxes sandbox-inbound <id> --from sender@example.com --subject "Test" (--text "Hello" | --html "<p>Hello</p>") [--to support@example.com]
  shipmail members list [--limit 25] [--cursor cur]
  shipmail members get <id>
  shipmail members invitations list
  shipmail members invite <email> --role admin|member [--all-mailboxes] [--mailbox <mailbox-id> ...] [--newsletter-editor] [--manage-only] [--idempotency-key key]
  shipmail members invitations cancel <invitation-id>
  shipmail members invitations approve <invitation-id>
  shipmail members invitations reject <invitation-id>
  shipmail members mailboxes grant <member-id> <mailbox-id>
  shipmail members mailboxes revoke <member-id> <mailbox-id>
  shipmail members manage-only <member-id> on|off
  shipmail inbox list <mailbox-id> [--folder-role inbox] [--search text] [--from text] [--to text] [--subject text] [--has-attachment [true|false]] [--unread [true|false]] [--after ISO] [--before ISO] [--limit 25] [--cursor cur]
  shipmail inbox message <mailbox-id> <message-id>
  shipmail inbox raw <mailbox-id> <message-id> [--output message.eml]  (the stored message as .eml; --output keeps the exact bytes)
  shipmail inbox security-review <mailbox-id> <message-id> --reason "Reviewed" --expected-content-sha256 HASH
  shipmail inbox threads <mailbox-id> [--attention-state needs_reply[,follow_up_due]] [--unread [true|false]] [--after ISO] [--before ISO] [--limit 25] [--cursor cur]
  During an index rebuild, inbox list can report search_index_incomplete with --search, --from, --to, or --subject.
  shipmail inbox thread <mailbox-id> <thread-id>
  shipmail inbox thread-attention <mailbox-id> <thread-id> (--done true | --track-reply true | --follow-up-at ISO|null) --expected-version 3, or --assign-to mem_...|null alone
  shipmail inbox draft <mailbox-id> <thread-id> --expected-version 3 (--text "Hello" | --html "<p>Hello</p>") [--add-signature true|false] [--reply-mode reply_all] [--quote-history [true|false]] [--attach file ...] [--staged-attachment-id sat_...]  (answers in the conversation; --quote-history quotes the earlier message at send)
  shipmail inbox compose-draft <mailbox-id> --to user@example.com [--add-signature true|false] [--cc ...] [--bcc ...] [--subject "Hi"] (--text "Hello" | --html "<p>Hello</p>") [--attach file ...] [--staged-attachment-id sat_...] [--idempotency-key key]  (saves a new message to Drafts; never sends)
  shipmail inbox get-compose-draft <mailbox-id> <draft-id>
  shipmail inbox update-compose-draft <mailbox-id> <draft-id> [--add-signature true|false] [--to ...] [--cc ...] [--bcc ...] [--subject "Hi"] [--text "Hello" | --html "<p>Hello</p>"] [--keep-attachment id ...] [--attach file ...] [--staged-attachment-id sat_...] [--clear-attachments]  (corrects a saved draft; never sends)
  shipmail inbox delete-compose-draft <mailbox-id> <draft-id>
  shipmail inbox drafts <mailbox-id> <thread-id>
  shipmail inbox get-draft <mailbox-id> <thread-id> <draft-id>
  shipmail inbox update-draft <mailbox-id> <thread-id> <draft-id> [--add-signature true|false] [--text "Hello" | --html "<p>Hello</p>"] [--keep-attachment id ...] [--attach file ...] [--staged-attachment-id sat_...] [--clear-attachments] [--quote-history true|false]  (the new body replaces the old one)
  shipmail inbox delete-draft <mailbox-id> <thread-id> <draft-id>
  shipmail inbox send-draft <mailbox-id> <thread-id> <draft-id> [--expected-content-sha256 hash] [--archive]
  shipmail inbox reply-message <mailbox-id> <message-id> --to user@example.com [--attach <file> ...] [--staged-attachment-id <id> ...] [--cc ...] [--bcc ...] (--text "Hello" | --html "<p>Hello</p>") [--track-reply true|false] [--add-signature] [--archive]
  shipmail inbox reply-thread <mailbox-id> <thread-id> --to user@example.com [--attach <file> ...] [--staged-attachment-id <id> ...] [--cc ...] [--bcc ...] (--text "Hello" | --html "<p>Hello</p>") [--track-reply true|false] [--add-signature] [--archive]
  shipmail inbox update <mailbox-id> <message-id> [--read true] [--starred false]
  shipmail inbox move <mailbox-id> <message-id> (--target-role archive | --target-folder-id fld)
  shipmail messages send (--mailbox-id mbx | --from 'Acme Support <hello@example.com>') --to user@example.com --subject "Hi" --text "Hello" [--attach file ...] [--scheduled-at ISO] [--track-reply true|false] [--add-signature] [--sandbox-outcome delivered|bounced|complained] [--client-reference crm-123] [--metadata JSON|@file] [--verification-code JSON|@file] [--source-rfc-message-id '<crm-123@example.com>'] [--header 'X-CRM-ID: 123'] [--json]
  shipmail messages send (--mailbox-id mbx | --from hello@example.com) --to user@example.com --template tpl_... [--template-version 2] [--var name=Ada ...]
  shipmail messages send-batch --messages JSON|@batch.json [--idempotency-key key] [--json]  (a JSON array of up to 50 messages send bodies; prints one line per item)
  shipmail messages list (--mailbox-id mbx | --client-reference crm-123 | --batch-id msgb_...) [--limit 25] [--cursor cur]
  shipmail messages analytics [--updated-after ISO] [--updated-before ISO] [--limit 100] [--cursor cur]
  shipmail messages get <message-id>
  shipmail messages reply <message-id> --to user@example.com [--attach <file> ...] [--staged-attachment-id <id> ...] [--cc ...] [--bcc ...] (--text "Hello" | --html "<p>Hello</p>") [--scheduled-at ISO] [--cancel-if-replied] [--track-reply true|false] [--add-signature] [--client-reference crm-reply-123] [--json] [--archive]
  shipmail messages invitation respond <message-id> --response accepted|tentative|declined
  shipmail threads list (--mailbox-id mbx | --batch-id msgb_...) [--attention-state waiting_on_them[,follow_up_due]] [--after ISO] [--before ISO] [--limit 25] [--cursor cur]
  shipmail scheduled-messages list [--include-held] [--include-cancelled] [--search text] [--limit 100]
  shipmail scheduled-messages get <message-id>
  shipmail scheduled-messages update <message-id> --to user@example.com --subject "Hi" --scheduled-at ISO [--cancel-if-replied true|false] (--text "Hello" | --html "<p>Hello</p>") [--attach file ...] [--staged-attachment-id sat_...]
  shipmail scheduled-messages update <message-id> --cancel-if-replied true|false
  shipmail scheduled-messages cancel <message-id>
  Scheduled message commands follow your mailbox access and the key's mailbox limits.
  shipmail reply-scans create --mailbox-id mbx --after ISO [--before ISO]
  shipmail reply-scans status <scan-id>
  shipmail reply-scans results <scan-id> [--limit 25] [--cursor cur]
  shipmail webhooks list
  shipmail webhooks create --url https://example.com/hook --events message.received,message.bounced [--authorization "Bearer key"] [--standard-webhooks-secret whsec_...] [--include-reply-text] [--authenticated-senders-only] [--allowed-sender jane@customer.com --allowed-sender customer.com]
  shipmail webhooks update <webhook-id> [--url https://example.com/hook] [--events message.received] [--description text] [--active true|false] [--authorization "Bearer key" | --clear-authorization] [--standard-webhooks-secret whsec_... | --clear-standard-webhooks-secret] [--include-reply-text true|false] [--authenticated-senders-only true|false] [--allowed-sender customer.com ... | --clear-allowed-senders]
  shipmail webhooks replay-delivery <webhook-id> <delivery-id> [--idempotency-key key]
  shipmail event-queues list [--limit 25] [--cursor cur]
  shipmail event-queues create --events message.received,message.bounced [--description text] [--mailbox-id mbx ...] [--domain-id dom ...] [--include-reply-text] [--authenticated-senders-only] [--allowed-sender customer.com ...]  (stores events for you to read with your API key; no public URL needed)
  shipmail event-queues get <event-queue-id>
  shipmail event-queues delete <event-queue-id>
  shipmail event-queues events <event-queue-id> [--limit 50]  (oldest unacknowledged events first; reading changes nothing)
  shipmail event-queues ack <event-queue-id> <event-id> [<event-id> ...]  (removes handled events; repeat events while has_more)
  shipmail transactional-domains list
  shipmail transactional-domains create --root-domain example.com --subdomain mail  (returns the DNS records to publish; run it again to resume an unfinished setup)
  shipmail transactional-domains get <transactional-domain-id>
  shipmail transactional-domains verify <transactional-domain-id>  (repeat until status is verified)
  shipmail transactional-domains delete <transactional-domain-id>
  shipmail transactional-senders list [--domain-id txdom_...]
  shipmail transactional-senders create --domain-id txdom_... --mailbox-id mbx --local-part hello --display-name "Acme"  (replies go to the mailbox)
  shipmail transactional-senders get <transactional-sender-id>
  shipmail transactional-senders update <transactional-sender-id> [--state active|disabled] [--mailbox-id mbx] [--refuse-disposable true|false]
  shipmail smtp-credentials list [--from notifications@notify.example.com]
  shipmail smtp-credentials create --from notifications@notify.example.com --name "Supabase Auth"  (prints the password once)
  shipmail smtp-credentials revoke <smtp-credential-id>
  shipmail suppressions add <email> [--scope all|marketing]
  shipmail suppressions list [--scope all|marketing|transactional|mailbox] [--reason hard_bounce|complaint|manual|soft_bounce|unsubscribe] [--email person@example.com] [--limit 25] [--cursor cur]  (lists newsletter opt-outs too, with source newsletter_optout; a key limited to some mailboxes, domains or audiences needs --email)
  shipmail suppressions remove <email>  (never removes a newsletter opt-out: use suppressions resubscribe)
  shipmail suppressions remove-batch <email> [email...]  (up to 500; one result per address: removed, not_found, skipped_consent_opt_out or failed)
  shipmail suppressions resubscribe <email> --consent-source "Asked to rejoin by email"  (lifts a newsletter opt-out with fresh consent)
  shipmail customers list [--email jane@acme.com | --domain acme.com | --external-source hubspot --external-id 42 | --q text] [--tag vip] [--limit 25] [--cursor cur]
  shipmail customers get <customer-id>
  shipmail customers create [--name "Jane Doe"] [--company Acme] [--notes text] [--service-level-id svl_...] [--email jane@acme.com ...] [--domain acme.com ...] [--fields JSON|@file] [--tag vip ...]
  shipmail customers update <customer-id> [--name ...] [--company ...] [--notes ...] [--service-level-id svl_... | --clear-service-level] [--email ... --domain ...] [--fields JSON|@file] [--tag vip ... | --clear-tags]  (--email and --domain replace all identifiers; --tag replaces all tags)
  shipmail customers upsert <source> <external-id> [--url https://crm.example.com/42] [same flags as update]  (creates or updates the customer that system knows by that id)
  shipmail customers delete <customer-id>
  shipmail customers reply-times
  shipmail customers fields
  shipmail templates list [--limit 25] [--cursor cur]
  shipmail templates create --name "Welcome" --subject "Welcome, {{name}}" (--html "<p>Hi {{name}}</p>" | --text "Hi {{name}}") [--fallback name=there ...] [--publish]
  shipmail templates get <template-id>
  shipmail templates update <template-id> [--name "..."] [--subject "..."] [--html "..." | --clear-html] [--text "..." | --clear-text] [--fallback key=value ... | --clear-fallbacks]
  shipmail templates delete <template-id>
  shipmail templates publish <template-id>
  shipmail templates render <template-id> [--var name=Ada ...] [--template-version 2]
  shipmail templates versions <template-id> [--limit 25] [--cursor cur]
  shipmail templates version <template-id> <version>
  shipmail templates restore <template-id> <version>
  shipmail newsletters create \\
    --audience-id aud_123 \\
    --sender-identity-id nwsid_456 \\
    --name "July changelog" \\
    --subject "What shipped in July" \\
    --blocks @blocks.json | --markdown @issue.md \\
    [--feed-entry-url https://example.com/post] [--styling-mode styled|plain] [--track-engagement true|false] [--add-utm-tags true|false] [--publish-target email_and_website|email|website] [--view-in-browser true|false] [--topics Databases,Observability] [--author-id author_123|none]
  shipmail newsletters duplicate <id>
  shipmail newsletters update nws_789 --subject "Updated subject" [--blocks @blocks-v2.json | --markdown @issue.md] [--topics Databases,Observability | --clear-topics] [--author-id author_123|none] [--feed-entry-url https://example.com/post] [--styling-mode styled|plain] [--track-engagement true|false] [--add-utm-tags true|false] [--view-in-browser true|false] [--subject-b "Second subject" | --clear-subject-b] [--subject-test-percent 1..25] [--subject-test-hours 1..72]
  shipmail newsletters preview <id> [--subscriber-id audmem_123] [--design JSON|@design.json]
  shipmail newsletters preview-images <id> [--views desktop,phone,dark] [--design JSON|@design.json] [--output-dir .]  (saves pictures of the email, by default desktop only)
  shipmail newsletters starting-points designs|layouts|templates|sections [<starting-point-id>] [--audience-id aud_123] [--cover agentic|saas|playful|developer] [--language en|fr|es]  (an id returns the blocks or the design to start from)
  shipmail newsletters recipients list <id> [--status pending|retrying|sending|sent|delivered|bounced|complained|failed|skipped|unsubscribed] [--reason opted_out|suppressed|never_email|undeliverable_domain|dormant|last_chance_waiting|no_longer_eligible|cancelled|content_in_review|email_removed|condition_not_met|topic|frequency|skipped_other|bounced|complained|unsubscribed|send_failed] [--limit 25] [--cursor cur]
  shipmail newsletters recipients by-email <id> <email>
  shipmail newsletters preflight <id>
  shipmail newsletters test-send <id> --recipient-email owner@example.com
  shipmail newsletters schedule <id> --scheduled-at 2026-08-01T09:00:00.000Z [--limit 500]
  shipmail newsletters send-more <id> [--count 1000]
  shipmail newsletters cancel <id>
  shipmail newsletters resume <id>
  shipmail newsletter-assets list [--kind image|video] [--q text] [--limit 25] [--cursor cur]
  shipmail newsletter-assets upload <file> [--filename name] [--content-type type] [--thumbnail poster.jpg]
  shipmail newsletter-assets register-url <url> [--filename name] [--thumbnail-url url]
  shipmail newsletter-sender-identities list [--limit 25] [--cursor cur]
  shipmail newsletter-sender-identities get <id>
  shipmail newsletter-sender-identities create --newsletter-domain-id nwsdom_123 --from-name "Acme" --business-name "Acme Ltd." [--postal-address "..."] [--footer-text "..."] [--make-default true]
  shipmail newsletter-sender-identities update <id> [--from-name "..."] [--business-name "..."] [--postal-address "..."] [--footer-text "..."] [--newsletter-domain-id nwsdom_123] [--make-default true]
  shipmail newsletter-sender-identities delete <id>
  shipmail newsletter-flows list [--audience-id aud_123]
  shipmail newsletter-flows create --audience-id aud_123 --name "Welcome" [--template empty|welcome_series|lead_magnet]
  shipmail newsletter-flows get <id>
  shipmail newsletter-flows update <id> [--name "..."] [--status on|off]
  shipmail newsletter-flows delete <id>
  shipmail newsletter-flows save-draft <id> --revision <number> --graph JSON|@graph.json
    Steps: email (next), wait (minutes, from arrival|last_email, next), condition (yes, no, then), exit.
  shipmail newsletter-flows publish <id> --revision <number> [--email-updated-at JSON|@timestamps.json] [--move-runs true|false]
    Wait for legacy reader conversion before using --move-runs true.
  shipmail newsletter-flows resume <id>
  shipmail newsletter-flows create-email <id> [--subject "..."] [--markdown @body.md | --blocks @blocks.json]
  shipmail newsletter-flows update-email <id> <newsletter-id> [--subject "..."] [--markdown @body.md | --blocks @blocks.json]
    Flow email options: --preview-text, --clear-preview-text, --sender-identity-id, --track-engagement, --add-utm-tags, --styling-mode
  shipmail newsletter-flows stats <id> [--version-id version]
  shipmail newsletter-flows list-runs <id> [--state waiting|sending|finished|stopped] [--subscriber-id id] [--limit 50]
  shipmail newsletter-flows start-runs <id> --subscriber-id id [--subscriber-id id ...]
  shipmail newsletter-flows stop-run <id> <run-id>
  shipmail newsletter-domains list [--limit 25] [--cursor cur]
  shipmail newsletter-domains get <id>
  shipmail newsletter-domains create --root-domain example.com --reply-to-address hello@example.com [--subdomain news | --main-domain] [--from-local-part updates] [--reply-to-name "Acme"]
  shipmail newsletter-domains verify <id>
  shipmail newsletter-domains delete <id>
  shipmail audiences list [--limit 25] [--cursor cur]
  shipmail audiences create <name> --consent-source "Signup form" [--description "..."]
  shipmail audiences get <id>
  shipmail audiences design get <audience-id>
  shipmail audiences design update <audience-id> --design JSON|@design.json
  shipmail audiences design preview <audience-id> [--design JSON|@design.json] [--layout classic|modern|editorial|brutalist|minimal|bold] [--views desktop,phone,dark] [--output-dir .]  (shows a design on a sample email and saves nothing; --views also saves pictures)
  shipmail audiences design publish <audience-id> --design JSON|@approved-design.json
  shipmail audiences website get <audience-id>
  shipmail audiences website update <audience-id> --changes JSON|@changes.json  (readers of a published website see the change at once)
  shipmail audiences website preview <audience-id> [--changes JSON|@changes.json] [--views desktop,phone,dark] [--output-dir .]  (a page with the change that opens for 1 hour; saves nothing)
  shipmail audiences website publish <audience-id>
  shipmail audiences website unpublish <audience-id>
  shipmail audiences website domain set <audience-id> <hostname>
  shipmail audiences website domain check <audience-id>
  shipmail audiences website domain remove <audience-id>
  shipmail audiences authors list <audience-id>
  shipmail audiences authors create <audience-id> --name "Jane Doe" [--photo-url https://...|none] [--show-in-email true|false] [--show-on-web true|false] [--reply-to-mailbox-id mbx_123|none]
  shipmail audiences authors update <audience-id> <author-id> [same flags as create]
  shipmail audiences authors delete <audience-id> <author-id>
  shipmail audiences update <id> [--name "..."] [--description "..."] [--view-in-browser-default true|false] [--track-engagement-default true|false] [--publish-target-default email_and_website|email|website] [--add-utm-tags-default true|false] [--feed-entry-url-default <url|null>] [--cleanup true|false] [--cleanup-ignored-issues 2..100] [--cleanup-inactive-days 30..3650] [--cleanup-send-last-chance true|false] [--confirmation-email-copy <JSON|@file|null>] [--last-chance-email-copy <JSON|@file|null>]
  shipmail audiences delete <id>
  shipmail audiences feed get <audience-id>
  shipmail audiences feed update <audience-id> [--enabled true|false] [--title "..."] [--subtitle "..."] [--site-url https://...] [--canonical-url https://...] [--author-name "..."] [--icon-url https://...] [--entry-limit 10..100] [--idempotency-key key]
  shipmail audiences feed rotate <audience-id> [--idempotency-key key]
  shipmail audiences feed revoke <audience-id> [--idempotency-key key]
  shipmail audiences welcome get <audience-id>
  shipmail audiences welcome enable|disable <audience-id> [--idempotency-key key]
  Deprecated welcome step writes. Use newsletter-flows to edit converted sequences.
  shipmail audiences welcome add-step <audience-id> --subject "Welcome" (--markdown @welcome.md | --blocks @blocks.json) [--wait-minutes 0] [--condition clicked|not_clicked|everyone] [--preview-text "..."] [--sender-identity-id nwsid_456]
  shipmail audiences welcome update-step <audience-id> <step-id> [--subject "..."] [--markdown @welcome.md | --blocks @blocks.json] [--wait-minutes 1440] [--condition clicked|not_clicked|everyone]
  shipmail audiences welcome remove-step <audience-id> <step-id>
  shipmail audiences segments list <audience-id>
  shipmail audiences segments create <audience-id> --name "Founders" --definition JSON|@segment.json [--idempotency-key key]
  shipmail audiences segments get <audience-id> <segment-id>
  shipmail audiences segments update <audience-id> <segment-id> [--name "..."] [--definition JSON|@segment.json]
  shipmail audiences segments delete <audience-id> <segment-id>
  shipmail audiences subscribers add <audience-id> <email> [--name "Jane"] [--consent-source "..."] [--signup-source checklist]  (a source starts the flows triggered by it)
  shipmail audiences subscribers add-batch <audience-id> (<email> ... | --subscribers JSON|@file) [--consent-source "..."] [--dry-run]  (up to 1000; --dry-run returns each row's outcome and adds no one)
  shipmail audiences subscribers list <audience-id> [--status subscribed] [--email jane@x.com] [--limit 25]
  shipmail audiences subscribers get <audience-id> <subscriber-id>
  shipmail audiences subscribers by-email <audience-id> <email>
  shipmail audiences subscribers update <audience-id> <subscriber-id> [--name "..."]
  shipmail audiences subscribers unsubscribe <audience-id> <subscriber-id> [--scope organization|audience]  (default organization: no newsletter of the organization reaches them; audience: leaves this audience only)
  shipmail audiences subscribers resubscribe <audience-id> <subscriber-id> --consent-source "Signup form"
  shipmail audiences subscribers resend-confirmation <audience-id> [--subscriber <subscriber-id> ...]
  shipmail audiences subscribers remove <audience-id> <subscriber-id>
  shipmail calendar calendars list --mailbox hello@example.com
    (the mailbox's calendars, then its owner's subscribed calendars when the key acts for that owner)
  shipmail calendar events list --mailbox hello@example.com --from 2026-08-01T00:00:00Z --to 2026-08-08T00:00:00Z [--calendar-id id|xcal_id] [--search "board review"] [--expand true] [--limit 100]
    (--search matches title, description, location and attendees; every word must match the start of a word)
    (a subscribed calendar's xcal_ id lists its read-only events; --search cannot be used with it)
  shipmail calendar events create --mailbox hello@example.com --title "Sync" --start 2026-08-01T14:00:00 [--timezone Europe/Paris] [--duration PT30M] [--invitation-language en|fr|es] [--attendees JSON|@file] [--reminders JSON|@file] [--operation-key key] [--video-url URL | --conferencing-provider google_meet] [--send-invitations true|false]
  shipmail calendar events get <event-id> --mailbox hello@example.com
  shipmail calendar events update <event-id> --mailbox hello@example.com [--title "..."] [--start ...] [--invitation-language en|fr|es] [--operation-key key] [--expected-revision sha256] [--send-guest-updates true|false]
    (a --start that moves a repeating event after its recurrence until gets a 422)
  shipmail calendar events delete <event-id> --mailbox hello@example.com
  shipmail calendar availability --mailbox hello@example.com --from 2026-08-03T00:00:00Z --to 2026-08-04T00:00:00Z [--duration 30] [--timezone Europe/Paris] [--days 1,2,3,4,5] [--window-start 540] [--window-end 1020]
  shipmail files ls [--folder <folder-id>] [--limit 25] [--cursor cur]
    (Team files in Drive only; the key's creator needs a seat)
  shipmail files get <id>
  shipmail files mkdir <name> [--parent <folder-id>]
  shipmail files mv <id> [--name "New name"] [--parent <folder-id>|root]
  shipmail files rm <id>  (moves the item to Trash for 30 days)
  shipmail files upload <path> [--name "Report.pdf"] [--parent <folder-id>] [--content-type application/pdf]  (up to 2 GB)
  shipmail files download <id> [--output path]  (default: the file's name in the current directory, never over an existing file)
  shipmail booking-settings get
  shipmail booking-settings update [--accent "#2563eb"] [--corners round|soft|square] [--show-badge true|false] [--embed-site example.com ... | --clear-embed-sites]
  shipmail bookings list [--booking-page-id <id>] [--status confirmed|cancelled] [--from <timestamp>] [--to <timestamp>] [--limit 25] [--cursor <cursor>]
  shipmail booking-pages list [--limit 25] [--cursor cur]
  shipmail booking-pages create [--zoom-cloud-recording true|false] [--zoom-meeting-summary true|false] [--last-bookable-date YYYY-MM-DD] [--redirect-url https://example.com/thanks] --name "Intro" --mailbox hello@example.com --slug intro --duration-minutes 30 --availability-days 1,2,3,4,5 --window-start-minutes 540 --window-end-minutes 1020 --timezone America/New_York [--lock-timezone true] [--conferencing-provider zoom|google_meet] [--notify-host true|false] [--additional-attendees email,email|none] [--require-email-verification true|false] [--questions JSON|@file] [--duration-options 15,30,60] [--weekly-hours JSON|@file] [--date-overrides JSON|@file] [--max-bookings-per-day 4] [--max-bookings-per-week 12] [--reminder-minutes-before 60,1440] [--follow-up-minutes-after 60|1440 --follow-up-message "..."|@file]
  shipmail booking-pages create --name "Consult" --mailbox hello@example.com --slug consult --duration-minutes 30 --timezone Europe/Lisbon --weekly-hours '[{"day":1,"start_minutes":540,"end_minutes":720},{"day":1,"start_minutes":780,"end_minutes":1020}]'
  shipmail booking-pages get <id>
  shipmail booking-pages duplicate <id> [--name "..."] [--slug copy] [--zoom-cloud-recording true|false] [--zoom-meeting-summary true|false] [--last-bookable-date YYYY-MM-DD|none] [--redirect-url https://example.com/thanks|none]
  shipmail booking-pages slots <id> [--from 2026-11-09T00:00:00Z] [--to 2026-11-16T00:00:00Z] [--duration 60]
  shipmail booking-pages update <id> [--zoom-cloud-recording true|false] [--zoom-meeting-summary true|false] [--last-bookable-date YYYY-MM-DD|none] [--redirect-url https://example.com/thanks|none] [--name "..."] [--lock-timezone true|false] [--conferencing-provider zoom|google_meet|none] [--active false] [--notify-host true|false] [--additional-attendees email,email|none] [--require-email-verification true|false] [--questions JSON|@file] [--duration-options 15,30,60|none] [--weekly-hours JSON|@file] [--date-overrides JSON|@file] [--max-bookings-per-day 4|none] [--max-bookings-per-week 12|none] [--reminder-minutes-before 60,1440|none] [--follow-up-minutes-after 60|1440|none] [--follow-up-message "..."|@file|none]
  shipmail booking-pages delete <id>
  shipmail booking-links list [--status open|booked|expired|revoked] [--limit 25] [--cursor cur]
  shipmail booking-links create --name "Call with Sam" --mailbox hello@example.com --duration-minutes 30 --timezone Europe/Lisbon --range 2026-11-02T09:00:00Z/2026-11-02T12:00:00Z [--range ...] [--source-page bkp_...] [--prefill JSON|@file] [--metadata JSON|@file] [--max-bookings 1|unlimited] [--expires-at 2026-11-10T00:00:00Z]
  shipmail booking-links get <id>
  shipmail booking-links update <id> [--name "..."] [--range start/end|none] [--max-bookings n|unlimited] [--expires-at iso|none] [--source-page id|none]
  shipmail booking-links revoke <id>

Organization settings:
  --default-timezone <zone|none>  IANA zone used when a request and your calendar name none.
                                  none clears it, so Etc/UTC applies.
  --models-enabled <true|false>   Turn AI features on or off for the organization.
                                  automatic_send_enabled is read-only.
  ai-settings prints each switch and, under effective, whether Shipmail has it in effect.
  update needs the organization:write permission and an Owner or Admin behind the credential.
  list works without a default organization, so after a login that covers several, pick one of
  its ids and sign in again with --organization.

Calendar time zones:
  calendar availability without --timezone, and calendar events create without --timezone for a
  timed event, use your calendar's time zone, then the organization's default, then Etc/UTC.

Draft files:
  --keep-attachment <id>         Keep a file the draft has now, by the id the draft returned.
                                 Repeat it. Ids change after every update; read the draft again.
  --staged-attachment-id <sat_>  On update-compose-draft and update-draft, add a staged upload.
  --attach <file>                Stage a local file through the mailbox and add it. Repeat it.
  --clear-attachments            Remove every file.
  With any of these, the draft's files become the kept ones, then the staged ones; without them
  the files stay. At most 20 files and 25 MB in total.

Attaching files:
  --attach <file>  Attach a local file. Repeat it for more files. The filename is the file's
                   name, and the content type comes from its extension (application/octet-stream
                   when unknown). Works on messages send (with --scheduled-at too), inbox draft,
                   inbox compose-draft, inbox update-compose-draft, inbox update-draft and
                   scheduled-messages update. Replies take no files.
  messages send puts the files inline when they total 7 MB or less: the whole email can be 10 MB,
  encoding included. Larger files, or files next to --staged-attachment-id, are staged through
  --mailbox-id first (up to 25 MB each). A transactional sender takes inline files only, so a
  --from send without --mailbox-id is refused when the files are over 7 MB. Drafts and
  scheduled-messages update always stage, through the draft's or the scheduled message's mailbox.

Booking page conferencing:
  --conferencing-provider <zoom|google_meet>  Create a meeting for every booking.
  --conferencing-provider none                Stop creating meeting links on update.

One-off booking links:
  --range <start>/<end>          A time the link offers, as two ISO instants. Repeat it, or
                                 separate ranges with commas. Without ranges, --source-page
                                 offers that booking page's weekly hours.
  --range none                   On update, drop the ranges and offer the source page's hours.
  --max-bookings <n|unlimited>   The link stops after this many bookings. Defaults to 1.
  --expires-at <iso|none>        The link stops taking bookings at this time.
  --source-page <id|none>        The booking page to copy weekly hours from.
  Revoking a link stops it at once and cannot be undone. Other flags: --description,
  --buffer-minutes, --minimum-notice-minutes, --conferencing-provider, --mailbox.

Templates:
  {{key}} in the subject, html or text is a variable. --html and --text take the value or @file.
  --fallback key=value     Default for a variable. Repeat it. A variable without one is required
                           at send time. On update, the given fallbacks replace all of them.
  --publish                On create, also publish the draft as version 1.
  update changes the draft; publish makes it the next version, which sends use. restore copies a
  version into the draft without publishing it. render previews the draft, or --template-version.
  messages send --template <id> sends the published version, or --template-version. --var
  key=value sets a variable (repeat it; values are text). --subject, --html and --text are refused
  with --template. A transactional sender refuses --staged-attachment-id, and an email it sends can
  be up to 10 MB, encoding included.

Held for review:
  An API key can hold email to outside addresses for review. Then messages send and messages
  reply to anyone outside your organization's domains send nothing: the email is saved as a draft
  in the sending mailbox and the command prints "Held for review: saved as draft <id>. Outside
  recipients: ..." (exit 0). A person sends the draft from Shipmail. --json prints the raw
  held_message body instead. --client-reference, --metadata and --track-reply true are kept with
  the draft and applied when the person sends it. --scheduled-at, --header, --verification-code
  and transactional senders are refused. messages send-batch prints "held for review, not sent"
  for each held item.

Replies:
  --archive moves the conversation to Archive after the reply is sent. It requires messages:write.
  The archive field reports pending, done, failed, cancelled or not_requested.

Batches and reply state:
  messages send-batch sends up to 50 messages in one request. A refused item does not stop the
  others. The same --idempotency-key keeps the batch id and never sends an item twice. To list who
  has not replied: threads list --batch-id msgb_... --attention-state waiting_on_them
  --before ISO. Attention states: needs_reply, waiting_on_them, done, follow_up_due,
  delivery_failed, no_action. --after (inclusive) and --before (exclusive) compare attention_since,
  or the last message time when it has none.

Conversation IDs:
  <thread-id> accepts a conversation ID (thd_...) or the mail-server thread ID. Store the
  conversation_id every response carries. thread_id is deprecated and unchanged.

Member access output:
  role is owner, admin, or member. mailbox_access.scope is all or selected. mailbox_ids is empty
  for all; selected IDs may be limited to mailboxes the API key can reach.

Member invitations and mailbox sharing:
  Needs the members:write permission, which is never granted by default. The invitee receives an
  email and creates their own account; no credential is returned. Without --all-mailboxes the
  invitation shares only the --mailbox IDs. --newsletter-editor applies to the member role only.
  --manage-only invites an Admin who sets up domains, mailboxes and settings, can't read mail and
  holds no seat; it takes no --all-mailboxes, --mailbox or --newsletter-editor.
  members manage-only <member-id> on switches an Owner or Admin to Manage only, which removes their
  mailbox access and revokes their credentials that reach mail; off restores mail access and takes
  a seat. Only the Owner restores access.
  Work-address invitations need approval after a claim. An address without a mailbox can return code=invite_no_mailbox.

Newsletter styling:
  --styling-mode <styled|plain>  styled applies Shipmail's email theme. plain sends your HTML without injected styles, width, or centering, so the reader's email client styles it.

Newsletter publish target:
  --publish-target <email_and_website|email|website>  Where the newsletter goes. email_and_website (default) sends it, and lists it on the audience's newsletter website and feed with --archive-visibility public. email is never listed on the website or feed. website is published on the website and feed at the scheduled time without any email; the audience needs its website or its feed on.
  --view-in-browser <true|false>  Add a View in browser link to the email, opening the issue's own page. Anyone with the link can open it. Defaults to true for a public email_and_website issue, false otherwise.
  --view-in-browser-default <true|false>  On audiences update, whether issues created in the dashboard for this audience start with a View in browser link. On by default.
  --publish-target-default <email_and_website|email|website>  On audiences update, where issues created in the dashboard for this audience go. A target that needs the web is email only while the audience has neither its website nor its feed on. Default email_and_website.
  --archive-visibility <private|public>  public lists the issue on the website and feed. Default private.

Newsletter tracking:
  --track-engagement <true|false>  Track opens and clicks for this newsletter. When left out on create, it follows the audience's --track-engagement-default (off unless turned on). Changes only while the newsletter is a draft or scheduled for later.
  --track-engagement-default <true|false>  On audiences update, whether new newsletters for this audience track opens and clicks when created without --track-engagement. Off by default.
  --add-utm-tags <true|false>  Add utm_source, utm_medium and utm_campaign to the newsletter's links in the email and the feed. Off by default. Changes only while the newsletter is a draft or scheduled for later.
  --add-utm-tags-default <true|false>  On audiences update, whether issues created in the dashboard for this audience add UTM tags to their links. Off by default.

Newsletter subject test:
  --subject-b <text>  Test a second subject. Each subject goes to --subject-test-percent of the subscribers (default 10); after --subject-test-hours (default 4) the one with more human clicks goes to the rest. Needs --track-engagement true.
  --clear-subject-b   Remove the second subject.

Engaged first:
  --limit <n>  On schedule, send only to the n most engaged subscribers. Send the rest with send-more, which takes --count or sends to everyone left.

List cleanup:
  --cleanup <true|false>  A cold subscriber gets one last-chance email instead of a newsletter, and becomes dormant if they do not click keep within 14 days.
  --cleanup-ignored-issues <n>  Tracked newsletters ignored in a row before a subscriber is cold (2 to 100, default 6).
  --cleanup-inactive-days <n>  Days without a sign of life before a subscriber is cold (30 to 3650, default 180).
  --cleanup-send-last-chance <true|false>  true (default) sends a cold subscriber the last-chance email first. false makes them dormant at the next send with no email.

Audience email wording:
  --confirmation-email-copy <JSON|@file|null>  The double opt-in confirmation email's own subject and message per language, for example {"en":{"subject":"Confirm your subscription","message":"One click and you are in."}}. A language left out uses the built-in wording; null or {} clears it.
  --last-chance-email-copy <JSON|@file|null>  The list-cleanup last-chance email's wording, in the same shape.
  Subject: one line, at most 120 characters. Message: plain text, at most 600 characters. No links or domain names, email addresses, phone numbers or invisible characters. The button, links, expiry, unsubscribe link and sender details stay fixed. Adding or changing wording needs a paid plan and newsletter sending in good standing.

Newsletter block prose:
  Paragraph, quote, callout, list-item, and column bodies accept bare text or sanitized inline HTML. Use <p> and <br> for line breaks.

Audience segments:
  --definition <JSON|@file>  {"match":"all"|"any","rules":[...]} with 1 to 10 rules, for example {"kind":"merge_field","field":"role","operator":"equals","value":"founder"}. Rule kinds: merge_field, join_date, engagement_tier, last_sign_of_life, issues_received.
  A segment's id is the segment_id a newsletter block's visibility takes. Delete is refused while a newsletter sends to the segment.

Newsletter feeds:
  --feed-entry-url <url>  Link this newsletter's Atom feed title to an http(s) URL instead of its Shipmail archive.
  --feed-entry-url-default <url|null>  On audiences update, the feed title link issues created in the dashboard for this audience start with. null clears it.
  --topics <a,b>  Up to 5 comma-separated topics, each listed as an Atom category in the feed. Updating with only --topics works on a sent issue too.
  --clear-topics  On newsletters update, remove every topic.

Sign-in:
  Run shipmail login once to sign in through the browser instead of using an API key.
  Run shipmail login --help for details.

Global options:
  --api-key <key>       API key. Defaults to SHIPMAIL_API_KEY, then the shipmail login session.
  --organization <id>   Organization for a login that can reach several. Defaults to
                        SHIPMAIL_ORGANIZATION, then the one saved by shipmail login.
  --base-url <url>      API base URL. Defaults to SHIPMAIL_BASE_URL or ${DEFAULT_BASE_URL}.
  --header "K: V"       Extra header for the generic api command. Repeatable.

Environment:
  SHIPMAIL_API_KEY      API key for authenticated commands.
  SHIPMAIL_ORGANIZATION Organization ID sent with a shipmail login session.
  SHIPMAIL_BASE_URL     Optional API base URL. Must be https on shipmail.to.
  SHIPMAIL_ALLOW_INSECURE_BASE_URL=1
                        Permit a non-https or non-shipmail.to base URL (development only).
`;
}

function loginUsage(): string {
  return `Usage:
  shipmail login [--no-browser] [--organization org_...]
  shipmail logout

shipmail login opens Shipmail in your browser. Sign in, choose the organizations the CLI may
reach, and approve. The CLI then runs commands without an API key.

  --no-browser          Print the sign-in URL without opening a browser.
  --organization <id>   Save a default organization, for a login that can reach several.

The login is saved in the macOS Keychain, in the Secret Service through secret-tool on Linux,
or otherwise in $XDG_CONFIG_HOME/shipmail/credentials.json (~/.config/shipmail/ by default),
readable only by you. It refreshes itself. An API key from --api-key or SHIPMAIL_API_KEY takes
precedence over the login.

shipmail logout revokes the login at Shipmail and deletes it from this computer.
`;
}

function requirePositional(positional: readonly string[], index: number, label: string): string {
  const value = positional[index];
  if (!value) throw new CliUsageError(`Missing ${label}.`);
  return value;
}

function inboxTextFilters(options: ParsedArgs["options"]): {
  from?: string;
  to?: string;
  subject?: string;
} {
  const from = getString(options, "from");
  const to = getString(options, "to");
  const subject = getString(options, "subject");
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(subject ? { subject } : {}),
  };
}

function inboxListParams(options: ParsedArgs["options"]): {
  folder_id?: string;
  folder_role?: (typeof INBOX_FOLDER_ROLES)[number];
  search_text?: string;
  from?: string;
  to?: string;
  subject?: string;
  has_attachment?: boolean;
  cursor?: string;
  after?: string;
  before?: string;
  limit?: number;
  has_keyword?: "$flagged" | "$seen" | "$draft" | "$answered" | "$forwarded";
  not_keyword?: "$flagged" | "$seen" | "$draft" | "$answered" | "$forwarded";
  unread?: boolean;
} {
  const params: ReturnType<typeof inboxListParams> = {};
  const folderId = getString(options, "folder-id");
  const folderRole = getString(options, "folder-role");
  const searchText = getString(options, "search");
  const hasAttachment = getBoolean(options, "has-attachment");
  const unread = getBoolean(options, "unread");
  const cursor = getString(options, "cursor");
  const after = getString(options, "after");
  const before = getString(options, "before");
  const limit = getNumber(options, "limit");
  const hasKeyword = getString(options, "has-keyword");
  const notKeyword = getString(options, "not-keyword");
  if (folderId) params.folder_id = folderId;
  if (folderRole) params.folder_role = enumValue("folder-role", folderRole, INBOX_FOLDER_ROLES);
  if (searchText) params.search_text = searchText;
  Object.assign(params, inboxTextFilters(options));
  if (hasAttachment !== undefined) params.has_attachment = hasAttachment;
  if (cursor) params.cursor = cursor;
  if (after) params.after = after;
  if (before) params.before = before;
  if (limit !== undefined) params.limit = limit;
  if (hasKeyword) params.has_keyword = enumValue("has-keyword", hasKeyword, INBOX_KEYWORDS);
  if (notKeyword) params.not_keyword = enumValue("not-keyword", notKeyword, INBOX_KEYWORDS);
  if (unread !== undefined) params.unread = unread;
  return params;
}

function messageRecipients(
  options: ParsedArgs["options"],
  key: string,
): readonly EmailRecipientInput[] {
  return getStringList(options, key);
}

function webhookEvents(options: ParsedArgs["options"]): readonly WebhookEventType[] {
  const events = getStringList(options, "events");
  if (events.length === 0) throw new CliUsageError("Provide at least one --events value.");

  const invalid = events.filter((event) => !WEBHOOK_EVENT_TYPE_SET.has(event));
  if (invalid.length > 0) {
    throw new CliUsageError(`Invalid webhook event type: ${invalid.join(", ")}.`);
  }

  return events.filter((event) => isWebhookEventType(event));
}

function webhookWriteOnlyOption(
  options: ParsedArgs["options"],
  name: "authorization" | "standard-webhooks-secret",
): string | undefined {
  const value = optionValue(options, name);
  if (value === undefined) return undefined;
  if (typeof value === "boolean") throw new CliUsageError(`Missing value for --${name}.`);
  return getString(options, name);
}

function webhookWriteOnlyUpdate(
  options: ParsedArgs["options"],
  name: "authorization" | "standard-webhooks-secret",
): string | null | undefined {
  const value = webhookWriteOnlyOption(options, name);
  const clear = getBoolean(options, `clear-${name}`) === true;
  if (value !== undefined && clear) {
    throw new CliUsageError(`Use --${name} or --clear-${name}, not both.`);
  }
  return clear ? null : value;
}

function webhookAllowedSenders(options: ParsedArgs["options"]): readonly string[] | undefined {
  const value = optionValue(options, "allowed-sender");
  if (value === undefined) return undefined;
  if (typeof value === "boolean") throw new CliUsageError("Missing value for --allowed-sender.");
  return getStringList(options, "allowed-sender");
}

function webhookAllowedSendersUpdate(
  options: ParsedArgs["options"],
): readonly string[] | null | undefined {
  const senders = webhookAllowedSenders(options);
  const clear = getBoolean(options, "clear-allowed-senders") === true;
  if (senders !== undefined && clear) {
    throw new CliUsageError("Use --allowed-sender or --clear-allowed-senders, not both.");
  }
  return clear ? null : senders;
}

function optionalIdList(
  options: ParsedArgs["options"],
  key: string,
): readonly string[] | undefined {
  const value = optionValue(options, key);
  if (value === undefined) return undefined;
  if (typeof value === "boolean") throw new CliUsageError(`Missing value for --${key}.`);
  return getStringList(options, key);
}

function webhookUpdateParams(options: ParsedArgs["options"]): UpdateWebhookParams {
  const authorization = webhookWriteOnlyUpdate(options, "authorization");
  const standardWebhooksSecret = webhookWriteOnlyUpdate(options, "standard-webhooks-secret");
  const url = getString(options, "url");
  const description = getString(options, "description");
  const active = getBoolean(options, "active");
  const includeReplyText = getBoolean(options, "include-reply-text");
  const authenticatedSendersOnly = getBoolean(options, "authenticated-senders-only");
  const allowedSenders = webhookAllowedSendersUpdate(options);
  const params: UpdateWebhookParams = {
    ...(url !== undefined ? { url } : {}),
    ...(optionValue(options, "events") !== undefined ? { events: webhookEvents(options) } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(active !== undefined ? { active } : {}),
    ...(authorization !== undefined ? { authorization } : {}),
    ...(standardWebhooksSecret !== undefined
      ? { standard_webhooks_secret: standardWebhooksSecret }
      : {}),
    ...(includeReplyText !== undefined ? { include_reply_text: includeReplyText } : {}),
    ...(authenticatedSendersOnly !== undefined
      ? { authenticated_senders_only: authenticatedSendersOnly }
      : {}),
    ...(allowedSenders !== undefined ? { allowed_senders: allowedSenders } : {}),
  };
  if (Object.keys(params).length === 0) {
    throw new CliUsageError("Nothing to update. Pass at least one webhook option.");
  }
  return params;
}

function webhookDeliveryParams(options: ParsedArgs["options"]): ListDeliveriesParams {
  const status = getString(options, "status");
  const eventType = getString(options, "event-type");

  return {
    cursor: getString(options, "cursor"),
    limit: getNumber(options, "limit"),
    ...(status ? { status } : {}),
    ...(eventType ? { event_type: eventType } : {}),
  };
}

function outboundMessageHeaders(
  options: ParsedArgs["options"],
): NonNullable<SendMessageParams["headers"]> {
  const headers = getStringList(options, "header");
  return headers.map((value) => {
    const index = value.indexOf(":");
    if (index <= 0) throw new CliUsageError("--header must use 'Name: value' format.");
    return { name: value.slice(0, index).trim(), value: value.slice(index + 1).trim() };
  });
}

async function messageMetadata(
  options: ParsedArgs["options"],
): Promise<SendMessageParams["metadata"]> {
  const raw = getString(options, "metadata");
  if (!raw) return undefined;
  const parsed = await readJsonInput(raw);
  if (!isMessageMetadata(parsed)) {
    throw new CliUsageError(
      "--metadata must be a JSON object of string, number, boolean or null values, or @path/to/file.json.",
    );
  }
  return parsed;
}

async function sendMessageParams(options: ParsedArgs["options"]): Promise<SendMessageParams> {
  const mailboxId = getString(options, "mailbox-id");
  const from = getString(options, "from");
  const to = messageRecipients(options, "to");
  const cc = messageRecipients(options, "cc");
  const bcc = messageRecipients(options, "bcc");
  const replyTo = getString(options, "reply-to");
  const headers = outboundMessageHeaders(options);
  const metadata = await messageMetadata(options);
  const verificationCode = await readJsonInput(getString(options, "verification-code"));
  if (verificationCode !== undefined && !isVerificationCode(verificationCode)) {
    throw new CliUsageError(
      "--verification-code needs a JSON object with code and origin strings, or @file.",
    );
  }

  if (!mailboxId && !from) throw new CliUsageError("Provide --mailbox-id or --from.");
  if (to.length === 0) throw new CliUsageError("Provide at least one --to recipient.");

  const common = {
    ...(mailboxId ? { mailbox_id: mailboxId } : {}),
    ...(from ? { from } : {}),
    to,
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}),
    ...(getString(options, "client-reference")
      ? { client_reference: getString(options, "client-reference") }
      : {}),
    ...(metadata ? { metadata } : {}),
    ...(verificationCode ? { verification_code: verificationCode } : {}),
    ...(getString(options, "source-rfc-message-id")
      ? { source_rfc_message_id: getString(options, "source-rfc-message-id") }
      : {}),
    ...(headers.length > 0 ? { headers } : {}),
    ...(getStringList(options, "staged-attachment-id").length > 0
      ? { staged_attachment_ids: getStringList(options, "staged-attachment-id") }
      : {}),
    ...(getString(options, "scheduled-at")
      ? { scheduled_at: getString(options, "scheduled-at") }
      : {}),
    ...(() => {
      const trackReply = getBoolean(options, "track-reply");
      return trackReply === undefined ? {} : { track_reply: trackReply };
    })(),
    ...(() => {
      const addSignature = getBoolean(options, "add-signature");
      return addSignature === undefined ? {} : { add_signature: addSignature };
    })(),
    ...(getString(options, "sandbox-outcome")
      ? {
          sandbox_outcome: getEnum(options, "sandbox-outcome", [
            "delivered",
            "bounced",
            "complained",
          ] as const),
        }
      : {}),
  };

  const templateId = getString(options, "template");
  const templateVersion = getNumber(options, "template-version");
  const variables = getKeyValues(options, "var");
  if (templateId) {
    for (const key of ["subject", "html", "text"] as const) {
      if (optionValue(options, key) !== undefined) {
        throw new CliUsageError(
          `--${key} cannot be used with --template: the template supplies the subject and body.`,
        );
      }
    }
    return {
      ...common,
      template: {
        id: templateId,
        ...(templateVersion !== undefined ? { version: templateVersion } : {}),
        ...(variables ? { variables } : {}),
      },
    };
  }
  if (templateVersion !== undefined || variables) {
    throw new CliUsageError("--template-version and --var need --template.");
  }

  const subject = getRequiredString(options, "subject");
  const text = getString(options, "text");
  const html = getString(options, "html");
  if (!text && !html) throw new CliUsageError("Provide --text or --html.");
  return {
    ...common,
    subject,
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
  };
}

async function replyToMessageParams(
  client: ShipmailClient,
  options: ParsedArgs["options"],
  resolveMailboxId: () => string | undefined | Promise<string | undefined>,
): Promise<ReplyToMessageParams> {
  const to = messageRecipients(options, "to");
  const cc = messageRecipients(options, "cc");
  const bcc = messageRecipients(options, "bcc");
  const text = getString(options, "text");
  const html = getString(options, "html");
  const archive = getBoolean(options, "archive");
  const headers = outboundMessageHeaders(options);
  const metadata = await messageMetadata(options);
  if (to.length === 0) throw new CliUsageError("Provide at least one --to recipient.");
  if (!text && !html) throw new CliUsageError("Provide --text or --html.");
  return attachToSend(
    client,
    {
      to,
      ...(archive === undefined ? {} : { archive }),
      ...withStagedIds(options, []),
      ...(cc.length > 0 ? { cc } : {}),
      ...(bcc.length > 0 ? { bcc } : {}),
      ...(html ? { html } : {}),
      ...(text ? { text } : {}),
      ...(getString(options, "client-reference")
        ? { client_reference: getString(options, "client-reference") }
        : {}),
      ...(metadata ? { metadata } : {}),
      ...(getString(options, "source-rfc-message-id")
        ? { source_rfc_message_id: getString(options, "source-rfc-message-id") }
        : {}),
      ...(headers.length > 0 ? { headers } : {}),
      ...(getString(options, "scheduled-at")
        ? { scheduled_at: getString(options, "scheduled-at") }
        : {}),
      ...cancelIfRepliedParam(options),
      ...(() => {
        const trackReply = getBoolean(options, "track-reply");
        return trackReply === undefined ? {} : { track_reply: trackReply };
      })(),
      ...(() => {
        const addSignature = getBoolean(options, "add-signature");
        return addSignature === undefined ? {} : { add_signature: addSignature };
      })(),
      ...(getString(options, "sandbox-outcome")
        ? {
            sandbox_outcome: getEnum(options, "sandbox-outcome", [
              "delivered",
              "bounced",
              "complained",
            ] as const),
          }
        : {}),
    },
    options,
    resolveMailboxId,
  );
}

const DOMAIN_HEALTH_PROVIDER_LABELS: Record<DomainHealthProvider, string> = {
  google: "Gmail",
  microsoft: "Outlook",
  yahoo: "Yahoo",
  apple: "iCloud",
  other: "Other",
};

function formatRecipients(count: number): string {
  return `${count} ${count === 1 ? "recipient" : "recipients"}`;
}

function formatDeliveryRate(rate: number | null): string {
  return rate === null ? "no results yet" : `${rate}% delivered`;
}

function writeDomainHealth(out: Output, health: DomainHealth): void {
  const { dns, blocklist, delivery } = health;
  const checks = [
    ["MX", dns.mx],
    ["SPF", dns.spf],
    ["DKIM", dns.dkim],
    ["DMARC", dns.dmarc],
  ] as const;
  const lines = [
    `${health.domain} (${health.domain_id})`,
    "",
    `DNS (checked ${dns.last_checked_at ?? "never"})`,
    ...checks.map(([name, ok]) => `  ${name.padEnd(6)}${ok ? "pass" : "fail"}`),
    "",
    `Spamhaus DBL: ${blocklist.listed ? `listed since ${blocklist.listed_since ?? "unknown"}` : "not listed"}`,
    "",
    `Delivery, last 30 days: ${formatDeliveryRate(delivery.delivery_rate)}`,
    `  ${formatRecipients(delivery.recipients)}: ${delivery.delivered} delivered, ${delivery.bounced} bounced, ${delivery.deferred} deferred, ${delivery.complained} complained`,
    ...delivery.providers.map(
      (p) =>
        `  ${DOMAIN_HEALTH_PROVIDER_LABELS[p.provider].padEnd(8)}${formatDeliveryRate(p.delivery_rate)}, ${formatRecipients(p.recipients)}, ${p.bounced} bounced, ${p.deferred} deferred, ${p.complained} complained`,
    ),
  ];
  out.write(`${lines.join("\n")}\n`);
}

async function runDomains(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.domains.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "search") {
    writeJson(
      out,
      await client.domains.search({ keyword: requirePositional(parsed.positional, 2, "keyword") }),
    );
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.domains.create({ name: requirePositional(parsed.positional, 2, "domain name") }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(out, await client.domains.get(requirePositional(parsed.positional, 2, "domain id")));
    return;
  }
  if (subcommand === "upload-logo") {
    const id = requirePositional(parsed.positional, 2, "domain id");
    const file = requirePositional(parsed.positional, 3, "logo file");
    const suffix = file.toLowerCase().split(".").at(-1);
    const contentType =
      suffix === "png" ? "image/png" : suffix === "jpg" || suffix === "jpeg" ? "image/jpeg" : null;
    if (contentType === null) throw new CliUsageError("Choose a PNG or JPEG file.");
    writeJson(
      out,
      await client.domains.uploadLogo(id, await readFile(realpathSync(file)), contentType),
    );
    return;
  }
  if (subcommand === "remove-logo") {
    const id = requirePositional(parsed.positional, 2, "domain id");
    await client.domains.removeLogo(id);
    writeJson(out, { ok: true, id });
    return;
  }
  if (subcommand === "update") {
    const publicName = getString(parsed.options, "public-name");
    const catchAll = getString(parsed.options, "catch-all-mailbox-id");
    if (publicName === undefined && catchAll === undefined) {
      throw new CliUsageError("Provide --public-name or --catch-all-mailbox-id.");
    }
    writeJson(
      out,
      await client.domains.update(requirePositional(parsed.positional, 2, "domain id"), {
        public_name: publicName,
        catch_all_mailbox_id: catchAll === "none" ? null : catchAll,
      }),
    );
    return;
  }
  if (subcommand === "dns-records") {
    writeJson(
      out,
      await client.domains.getDnsRecords(requirePositional(parsed.positional, 2, "domain id")),
    );
    return;
  }
  if (subcommand === "health") {
    const health = await client.domains.getHealth(
      requirePositional(parsed.positional, 2, "domain id"),
    );
    if (getBoolean(parsed.options, "json") === true) writeJson(out, health);
    else writeDomainHealth(out, health);
    return;
  }
  if (subcommand === "verify") {
    writeJson(
      out,
      await client.domains.verify(requirePositional(parsed.positional, 2, "domain id")),
    );
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "domain id");
    await client.domains.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown domains command.");
}

async function runMailboxes(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.mailboxes.list({
        domain_id: getString(parsed.options, "domain-id"),
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const displayName = getString(parsed.options, "display-name");
    const passwordValue = getString(parsed.options, "password");
    const passwordFile = getString(parsed.options, "password-file");
    const generatePassword = getBoolean(parsed.options, "generate-password") === true;
    if (
      [Boolean(passwordValue), Boolean(passwordFile), generatePassword].filter(Boolean).length > 1
    ) {
      throw new CliUsageError(
        "Pass only one of --password, --password-file, or --generate-password.",
      );
    }
    if (!passwordValue && !passwordFile && !generatePassword) {
      throw new CliUsageError("Missing --password, --password-file, or --generate-password.");
    }
    const password = passwordFile
      ? (await readFile(passwordFile, "utf8")).replace(/\r?\n$/, "")
      : passwordValue;
    const credentials = generatePassword
      ? { generate_password: true as const }
      : password
        ? { password }
        : undefined;
    if (!credentials) {
      throw new CliUsageError("Mailbox password must not be empty.");
    }
    writeJson(
      out,
      await client.mailboxes.create({
        domain_id: getRequiredString(parsed.options, "domain-id"),
        address: getRequiredString(parsed.options, "address"),
        ...credentials,
        ...(displayName ? { display_name: displayName } : {}),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.mailboxes.get(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "update") {
    const displayName = getString(parsed.options, "display-name");
    const agentSecurityHold = getBoolean(parsed.options, "agent-security-hold");
    if (displayName === undefined && agentSecurityHold === undefined) {
      throw new CliUsageError("Provide --display-name or --agent-security-hold.");
    }
    writeJson(
      out,
      await client.mailboxes.update(requirePositional(parsed.positional, 2, "mailbox id"), {
        ...(displayName !== undefined ? { display_name: displayName } : {}),
        ...(agentSecurityHold !== undefined ? { agent_security_hold: agentSecurityHold } : {}),
      }),
    );
    return;
  }
  if (subcommand === "suspend") {
    writeJson(
      out,
      await client.mailboxes.suspend(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "resume") {
    writeJson(
      out,
      await client.mailboxes.resume(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "export") {
    writeJson(
      out,
      await client.mailboxes.createExport(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "export-status") {
    writeJson(
      out,
      await client.mailboxes.getExport(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "export id"),
      ),
    );
    return;
  }
  if (subcommand === "import-resume") {
    writeJson(
      out,
      await client.mailboxes.resumeImport(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "import id"),
      ),
    );
    return;
  }
  if (subcommand === "import-restore") {
    const fileIds = getStringList(parsed.options, "file-id");
    writeJson(
      out,
      await client.mailboxes.restoreImport(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "import id"),
        { file_ids: fileIds },
      ),
    );
    return;
  }
  if (subcommand === "import-stop-sync") {
    writeJson(
      out,
      await client.mailboxes.stopImportSync(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "import id"),
      ),
    );
    return;
  }
  if (subcommand === "app-passwords") {
    const command = requirePositional(parsed.positional, 2, "app-password command");
    const mailboxId = requirePositional(parsed.positional, 3, "mailbox id");
    if (command === "list") {
      writeJson(out, await client.mailboxes.listAppPasswords(mailboxId));
      return;
    }
    if (command === "create") {
      const expiresAt = getNullableString(parsed.options, "expires-at");
      const allowedCidrs = getStringList(parsed.options, "allowed-cidr");
      const params: CreateMailboxAppPasswordParams = {
        name: getRequiredString(parsed.options, "name"),
        ...(expiresAt !== undefined ? { expires_at: expiresAt } : {}),
        ...(allowedCidrs.length > 0 ? { allowed_cidrs: allowedCidrs } : {}),
      };
      writeJson(out, await client.mailboxes.createAppPassword(mailboxId, params));
      return;
    }
    if (command === "revoke") {
      const appPasswordId = requirePositional(parsed.positional, 4, "app password id");
      await client.mailboxes.revokeAppPassword(mailboxId, appPasswordId);
      writeJson(out, { ok: true, id: appPasswordId });
      return;
    }
    throw new CliUsageError("Unknown mailboxes app-passwords command.");
  }
  if (subcommand === "folders") {
    writeJson(
      out,
      await client.mailboxes.listFolders(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "identities") {
    writeJson(
      out,
      await client.mailboxes.listIdentities(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "rules") {
    writeJson(
      out,
      await client.mailboxes.getRules(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "aliases") {
    writeJson(
      out,
      await client.mailboxes.listAliases(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "alias-add") {
    const domainId = getString(parsed.options, "domain-id");
    const idempotencyKey = getString(parsed.options, "idempotency-key");
    writeJson(
      out,
      await client.mailboxes.createAlias(
        requirePositional(parsed.positional, 2, "mailbox id"),
        {
          address: getRequiredString(parsed.options, "address"),
          ...(domainId !== undefined ? { domain_id: domainId } : {}),
        },
        idempotencyKey ? { idempotencyKey } : undefined,
      ),
    );
    return;
  }
  if (subcommand === "alias-remove") {
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const aliasId = requirePositional(parsed.positional, 3, "alias id");
    await client.mailboxes.deleteAlias(mailboxId, aliasId);
    writeJson(out, { ok: true, id: aliasId });
    return;
  }
  if (subcommand === "forwarding") {
    writeJson(
      out,
      await client.mailboxes.listForwarding(requirePositional(parsed.positional, 2, "mailbox id")),
    );
    return;
  }
  if (subcommand === "forwarding-add") {
    writeJson(
      out,
      await client.mailboxes.createForwarding(
        requirePositional(parsed.positional, 2, "mailbox id"),
        {
          destination: getRequiredString(parsed.options, "destination"),
          sender: getString(parsed.options, "sender") ?? null,
          recipient: getString(parsed.options, "recipient") ?? null,
          ...(getBoolean(parsed.options, "rules-only") === true ? { rules_only: true } : {}),
          ...skipAutomatedParam(parsed.options),
        },
      ),
    );
    return;
  }
  if (subcommand === "forwarding-remove") {
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const forwardingId = requirePositional(parsed.positional, 3, "forwarding id");
    await client.mailboxes.deleteForwarding(mailboxId, forwardingId);
    writeJson(out, { ok: true, id: forwardingId });
    return;
  }
  if (subcommand === "delivery-routing") {
    writeJson(
      out,
      await client.mailboxes.getDeliveryRouting(
        requirePositional(parsed.positional, 2, "mailbox id"),
      ),
    );
    return;
  }
  if (subcommand === "delivery-routing-set") {
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const mode = getRequiredString(parsed.options, "mode");
    const destinationMailboxIds = getStringList(parsed.options, "destination-mailbox-id");
    let params: UpdateMailboxDeliveryRoutingParams;
    if (mode === "keep") {
      if (destinationMailboxIds.length > 0 || getString(parsed.options, "fallback-mailbox-id")) {
        throw new CliUsageError(
          "--destination-mailbox-id and --fallback-mailbox-id cannot be used with --mode keep.",
        );
      }
      params = { mode: "keep" };
    } else if (mode === "fixed") {
      const [destinationMailboxId] = destinationMailboxIds;
      if (destinationMailboxIds.length !== 1 || destinationMailboxId === undefined) {
        throw new CliUsageError("--mode fixed requires exactly one --destination-mailbox-id.");
      }
      params = {
        mode: "fixed",
        destination_mailbox_id: destinationMailboxId,
        fallback_mailbox_id: getRequiredString(parsed.options, "fallback-mailbox-id"),
      };
    } else if (mode === "round-robin") {
      if (destinationMailboxIds.length < 2) {
        throw new CliUsageError(
          "--mode round-robin requires at least two --destination-mailbox-id values.",
        );
      }
      params = {
        mode: "round_robin",
        destination_mailbox_ids: destinationMailboxIds,
        fallback_mailbox_id: getRequiredString(parsed.options, "fallback-mailbox-id"),
      };
    } else {
      throw new CliUsageError("--mode must be keep, fixed, or round-robin.");
    }
    writeJson(out, await client.mailboxes.updateDeliveryRouting(mailboxId, params));
    return;
  }
  if (subcommand === "stage-attachment") {
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const filePath = requirePositional(parsed.positional, 3, "file");
    const data = await readFile(realpathSync(filePath));
    writeJson(
      out,
      await client.mailboxes.stageAttachment(mailboxId, {
        filename:
          getString(parsed.options, "filename") ?? filePath.split(/[\\/]/).at(-1) ?? "attachment",
        data,
        content_type: getString(parsed.options, "content-type"),
      }),
    );
    return;
  }
  if (subcommand === "prepare-attachment-upload") {
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const filePath = requirePositional(parsed.positional, 3, "file");
    const data = await readFile(realpathSync(filePath));
    writeJson(
      out,
      await client.mailboxes.prepareStagedAttachmentUpload(mailboxId, {
        filename:
          getString(parsed.options, "filename") ?? filePath.split(/[\\/]/).at(-1) ?? "attachment",
        content_type: getString(parsed.options, "content-type") ?? "application/octet-stream",
        size: data.byteLength,
        sha256: createHash("sha256").update(data).digest("hex"),
      }),
    );
    return;
  }
  if (subcommand === "sandbox-inbound") {
    const text = getString(parsed.options, "text");
    const html = getString(parsed.options, "html");
    if (!text && !html) throw new CliUsageError("Provide --text or --html.");
    const to = messageRecipients(parsed.options, "to");
    const cc = messageRecipients(parsed.options, "cc");
    const headers = outboundMessageHeaders(parsed.options);
    writeJson(
      out,
      await client.mailboxes.injectSandboxInbound(
        requirePositional(parsed.positional, 2, "mailbox id"),
        {
          from: getRequiredString(parsed.options, "from"),
          ...(to.length > 0 ? { to } : {}),
          ...(cc.length > 0 ? { cc } : {}),
          subject: getRequiredString(parsed.options, "subject"),
          ...(text ? { text } : {}),
          ...(html ? { html } : {}),
          ...(getString(parsed.options, "message-id")
            ? { message_id: getString(parsed.options, "message-id") }
            : {}),
          ...(getString(parsed.options, "in-reply-to")
            ? { in_reply_to: getString(parsed.options, "in-reply-to") }
            : {}),
          ...(getStringList(parsed.options, "reference").length > 0
            ? { references: getStringList(parsed.options, "reference") }
            : {}),
          ...(getString(parsed.options, "received-at")
            ? { received_at: getString(parsed.options, "received-at") }
            : {}),
          ...(headers.length > 0 ? { headers } : {}),
        },
      ),
    );
    return;
  }
  throw new CliUsageError("Unknown mailboxes command.");
}

async function runInbox(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.mailboxes.listInboxMessages(
        requirePositional(parsed.positional, 2, "mailbox id"),
        inboxListParams(parsed.options),
      ),
    );
    return;
  }
  if (subcommand === "thread") {
    writeJson(
      out,
      await client.mailboxes.getInboxThread(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
      ),
    );
    return;
  }
  if (subcommand === "message") {
    writeJson(
      out,
      await client.mailboxes.getInboxMessage(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "message id"),
      ),
    );
    return;
  }
  if (subcommand === "raw") {
    const bytes = await client.mailboxes.downloadInboxMessageRaw(
      requirePositional(parsed.positional, 2, "mailbox id"),
      requirePositional(parsed.positional, 3, "message id"),
    );
    const outputPath = getString(parsed.options, "output");
    if (outputPath) {
      await writeFile(outputPath, bytes);
      out.write(`${outputPath}\n`);
    } else {
      out.write(new TextDecoder().decode(bytes));
    }
    return;
  }
  if (subcommand === "security-review") {
    writeJson(
      out,
      await client.mailboxes.releaseInboxMessageSecurity(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "message id"),
        {
          decision: "release",
          reason: getRequiredString(parsed.options, "reason"),
          expected_content_sha256: getRequiredString(parsed.options, "expected-content-sha256"),
        },
      ),
    );
    return;
  }
  if (subcommand === "threads") {
    writeJson(
      out,
      await client.mailboxes.listInboxThreads(
        requirePositional(parsed.positional, 2, "mailbox id"),
        {
          attention_state: getEnumList(
            parsed.options,
            "attention-state",
            INBOX_THREAD_ATTENTION_STATES,
          ),
          unread: getBoolean(parsed.options, "unread"),
          sort_by: getEnum(parsed.options, "sort-by", ["attention_since", "last_message_at"]),
          order: getEnum(parsed.options, "order", ["asc", "desc"]),
          ...(getString(parsed.options, "after")
            ? { after: getString(parsed.options, "after") }
            : {}),
          ...(getString(parsed.options, "before")
            ? { before: getString(parsed.options, "before") }
            : {}),
          ...(getString(parsed.options, "cursor")
            ? { cursor: getString(parsed.options, "cursor") }
            : {}),
          ...(getNumber(parsed.options, "limit") !== undefined
            ? { limit: getNumber(parsed.options, "limit") }
            : {}),
        },
      ),
    );
    return;
  }
  if (subcommand === "thread-attention") {
    const done = getBoolean(parsed.options, "done");
    const trackReply = getBoolean(parsed.options, "track-reply");
    const followUpAt = getString(parsed.options, "follow-up-at");
    const assignTo = getString(parsed.options, "assign-to");
    const expectedVersion = getNumber(parsed.options, "expected-version");
    const changesAttention =
      done !== undefined || trackReply !== undefined || followUpAt !== undefined;
    let params: UpdateInboxThreadAttentionParams;
    if (assignTo !== undefined) {
      if (changesAttention || expectedVersion !== undefined) {
        throw new CliUsageError(
          "Use --assign-to alone, without --done, --track-reply, --follow-up-at or --expected-version.",
        );
      }
      params = { assigned_member_id: assignTo === "null" ? null : assignTo };
    } else {
      if (!changesAttention || expectedVersion === undefined) {
        throw new CliUsageError(
          "Provide --done, --track-reply or --follow-up-at with --expected-version, or --assign-to.",
        );
      }
      if (done === true && trackReply === true) {
        throw new CliUsageError("Cannot combine --done true with --track-reply true.");
      }
      params = {
        ...(done === undefined ? {} : { done }),
        ...(trackReply === undefined ? {} : { track_reply: trackReply }),
        ...(followUpAt === undefined
          ? {}
          : { follow_up_at: followUpAt === "null" ? null : followUpAt }),
        expected_version: expectedVersion,
      };
    }
    writeJson(
      out,
      await client.mailboxes.updateInboxThreadAttention(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
        params,
      ),
    );
    return;
  }
  if (subcommand === "draft") {
    const expectedVersion = getNumber(parsed.options, "expected-version");
    if (expectedVersion === undefined) {
      throw new CliUsageError("Provide --expected-version.");
    }
    const text = await readTextInput(getString(parsed.options, "text"));
    const html = await readTextInput(getString(parsed.options, "html"));
    if (!text && !html) throw new CliUsageError("Provide --text or --html.");
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const threadId = requirePositional(parsed.positional, 3, "thread id");
    const replyModeOption = getString(parsed.options, "reply-mode");
    const replyMode = replyModeOption
      ? enumValue("reply-mode", replyModeOption, REPLY_MODES)
      : undefined;
    const attachedIds = await stageAttachOption(client, mailboxId, parsed.options);
    writeJson(
      out,
      await client.mailboxes.createInboxReplyDraft(mailboxId, threadId, {
        expected_version: expectedVersion,
        ...draftSignatureParam(parsed.options),
        ...(text ? { text } : {}),
        ...(html ? { html } : {}),
        ...withStagedIds(parsed.options, attachedIds),
        ...(replyMode ? { reply_mode: replyMode } : {}),
        ...quoteHistoryParam(parsed.options),
      }),
    );
    return;
  }
  if (subcommand === "compose-draft") {
    const to = messageRecipients(parsed.options, "to");
    const cc = messageRecipients(parsed.options, "cc");
    const bcc = messageRecipients(parsed.options, "bcc");
    const subject = getString(parsed.options, "subject");
    const text = await readTextInput(getString(parsed.options, "text"));
    const html = await readTextInput(getString(parsed.options, "html"));
    const idempotencyKey = getString(parsed.options, "idempotency-key");
    if (to.length === 0) throw new CliUsageError("Provide at least one --to recipient.");
    if (!text && !html) throw new CliUsageError("Provide --text or --html.");
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const attachedIds = await stageAttachOption(client, mailboxId, parsed.options);
    writeJson(
      out,
      await client.mailboxes.createInboxDraft(
        mailboxId,
        {
          to,
          ...(cc.length > 0 ? { cc } : {}),
          ...(bcc.length > 0 ? { bcc } : {}),
          ...(subject !== undefined ? { subject } : {}),
          ...draftSignatureParam(parsed.options),
          ...(text ? { text } : {}),
          ...(html ? { html } : {}),
          ...withStagedIds(parsed.options, attachedIds),
        },
        idempotencyKey ? { idempotencyKey } : undefined,
      ),
    );
    return;
  }
  if (subcommand === "get-compose-draft") {
    writeJson(
      out,
      await client.mailboxes.getInboxDraft(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "draft id"),
      ),
    );
    return;
  }
  if (subcommand === "delete-compose-draft") {
    const draftId = requirePositional(parsed.positional, 3, "draft id");
    await client.mailboxes.deleteInboxDraft(
      requirePositional(parsed.positional, 2, "mailbox id"),
      draftId,
    );
    writeJson(out, { ok: true, id: draftId });
    return;
  }
  if (subcommand === "update-compose-draft") {
    const to = messageRecipients(parsed.options, "to");
    const cc = messageRecipients(parsed.options, "cc");
    const bcc = messageRecipients(parsed.options, "bcc");
    const subject = getString(parsed.options, "subject");
    const text = await readTextInput(getString(parsed.options, "text"));
    const html = await readTextInput(getString(parsed.options, "html"));
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const draftId = requirePositional(parsed.positional, 3, "draft id");
    const attachedIds = await stageAttachOption(client, mailboxId, parsed.options);
    const params = {
      ...(to.length > 0 ? { to } : {}),
      ...(cc.length > 0 ? { cc } : {}),
      ...(bcc.length > 0 ? { bcc } : {}),
      ...(subject !== undefined ? { subject } : {}),
      ...draftSignatureParam(parsed.options),
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
      ...draftAttachmentsParam(parsed.options, attachedIds),
    };
    if (Object.keys(params).length === 0) {
      throw new CliUsageError("Provide at least one field to change.");
    }
    writeJson(out, await client.mailboxes.updateInboxDraft(mailboxId, draftId, params));
    return;
  }
  if (subcommand === "drafts") {
    writeJson(
      out,
      await client.mailboxes.listInboxReplyDrafts(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
      ),
    );
    return;
  }
  if (subcommand === "get-draft") {
    writeJson(
      out,
      await client.mailboxes.getInboxReplyDraft(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
        requirePositional(parsed.positional, 4, "draft id"),
      ),
    );
    return;
  }
  if (subcommand === "update-draft") {
    const text = await readTextInput(getString(parsed.options, "text"));
    const html = await readTextInput(getString(parsed.options, "html"));
    const mailboxId = requirePositional(parsed.positional, 2, "mailbox id");
    const threadId = requirePositional(parsed.positional, 3, "thread id");
    const draftId = requirePositional(parsed.positional, 4, "draft id");
    const attachments = draftAttachmentsParam(
      parsed.options,
      await stageAttachOption(client, mailboxId, parsed.options),
    );
    const quoteHistory = quoteHistoryParam(parsed.options);
    if (
      !text &&
      !html &&
      !attachments.attachments &&
      quoteHistory.quote_history === undefined &&
      draftSignatureParam(parsed.options).add_signature === undefined
    ) {
      throw new CliUsageError(
        "Provide --text, --html, --add-signature, --quote-history or a draft file option.",
      );
    }
    writeJson(
      out,
      await client.mailboxes.updateInboxReplyDraft(mailboxId, threadId, draftId, {
        ...draftSignatureParam(parsed.options),
        ...(text ? { text } : {}),
        ...(html ? { html } : {}),
        ...attachments,
        ...quoteHistory,
      }),
    );
    return;
  }
  if (subcommand === "delete-draft") {
    const draftId = requirePositional(parsed.positional, 4, "draft id");
    await client.mailboxes.deleteInboxReplyDraft(
      requirePositional(parsed.positional, 2, "mailbox id"),
      requirePositional(parsed.positional, 3, "thread id"),
      draftId,
    );
    writeJson(out, { ok: true, id: draftId });
    return;
  }
  if (subcommand === "send-draft") {
    const expectedContentSha256 = getString(parsed.options, "expected-content-sha256");
    writeJson(
      out,
      await client.mailboxes.sendInboxReplyDraft(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
        requirePositional(parsed.positional, 4, "draft id"),
        { expectedContentSha256, archive: getBoolean(parsed.options, "archive") },
      ),
    );
    return;
  }
  if (subcommand === "reply-message") {
    writeJson(
      out,
      await client.mailboxes.replyToInboxMessage(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "message id"),
        await replyToMessageParams(client, parsed.options, () =>
          requirePositional(parsed.positional, 2, "mailbox id"),
        ),
      ),
    );
    return;
  }
  if (subcommand === "reply-thread") {
    writeJson(
      out,
      await client.mailboxes.replyToInboxThread(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "thread id"),
        await replyToMessageParams(client, parsed.options, () =>
          requirePositional(parsed.positional, 2, "mailbox id"),
        ),
      ),
    );
    return;
  }
  if (subcommand === "update") {
    const read = getBoolean(parsed.options, "read");
    const starred = getBoolean(parsed.options, "starred");
    if (read === undefined && starred === undefined) {
      throw new CliUsageError("Provide --read or --starred.");
    }
    writeJson(
      out,
      await client.mailboxes.updateInboxMessage(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "message id"),
        {
          ...(read !== undefined ? { read } : {}),
          ...(starred !== undefined ? { starred } : {}),
        },
      ),
    );
    return;
  }
  if (subcommand === "move") {
    const targetRole = getString(parsed.options, "target-role");
    const targetFolderId = getString(parsed.options, "target-folder-id");
    if (Boolean(targetRole) === Boolean(targetFolderId)) {
      throw new CliUsageError("Provide exactly one of --target-role or --target-folder-id.");
    }
    writeJson(
      out,
      await client.mailboxes.moveInboxMessage(
        requirePositional(parsed.positional, 2, "mailbox id"),
        requirePositional(parsed.positional, 3, "message id"),
        {
          ...(getString(parsed.options, "from-folder-id")
            ? { from_folder_id: getString(parsed.options, "from-folder-id") }
            : {}),
          ...(targetRole
            ? { target_role: enumValue("target-role", targetRole, MOVE_TARGET_ROLES) }
            : {}),
          ...(targetFolderId ? { target_folder_id: targetFolderId } : {}),
        },
      ),
    );
    return;
  }
  throw new CliUsageError("Unknown inbox command.");
}

async function runReplyScans(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "create") {
    const mailboxIds = getStringList(parsed.options, "mailbox-id");
    const after = getString(parsed.options, "after");
    if (mailboxIds.length === 0 || !after) {
      throw new CliUsageError("Provide --mailbox-id and --after.");
    }
    writeJson(
      out,
      await client.replyScans.create({
        mailbox_ids: [...mailboxIds],
        after,
        ...(getString(parsed.options, "before")
          ? { before: getString(parsed.options, "before") }
          : {}),
      }),
    );
    return;
  }
  const scanId = requirePositional(parsed.positional, 2, "scan id");
  if (subcommand === "status") {
    writeJson(out, await client.replyScans.get(scanId));
    return;
  }
  if (subcommand === "results") {
    writeJson(
      out,
      await client.replyScans.listResults(scanId, {
        ...(getString(parsed.options, "cursor")
          ? { cursor: getString(parsed.options, "cursor") }
          : {}),
        ...(getNumber(parsed.options, "limit") !== undefined
          ? { limit: getNumber(parsed.options, "limit") }
          : {}),
      }),
    );
    return;
  }
  throw new CliUsageError("Unknown reply-scans command.");
}

async function runMessages(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "send") {
    if (parsed.options["cancel-if-replied"] !== undefined) {
      throw new CliUsageError("Use --cancel-if-replied with messages reply.");
    }
    const params = await sendMessageParams(parsed.options);
    writeSendResult(
      out,
      await client.messages.send(
        await attachToSend(client, params, parsed.options, () => params.mailbox_id),
      ),
      parsed.options,
    );
    return;
  }
  if (subcommand === "send-batch") {
    const idempotencyKey = getString(parsed.options, "idempotency-key");
    writeBatchResult(
      out,
      await client.request<MessageBatch>({
        method: "POST",
        path: "/messages/batch",
        body: { messages: await readBatchMessages(getRequiredString(parsed.options, "messages")) },
        methodOptions: idempotencyKey ? { idempotencyKey } : undefined,
      }),
      parsed.options,
    );
    return;
  }
  if (subcommand === "list") {
    const mailboxId = getString(parsed.options, "mailbox-id");
    const clientReference = getString(parsed.options, "client-reference");
    const batchId = getString(parsed.options, "batch-id");
    const filters = {
      mailbox_id: mailboxId,
      client_reference: clientReference,
      batch_id: batchId,
      cursor: getString(parsed.options, "cursor"),
      limit: getNumber(parsed.options, "limit"),
    };
    let params: ListMessagesParams;
    if (mailboxId) params = { ...filters, mailbox_id: mailboxId };
    else if (clientReference) params = { ...filters, client_reference: clientReference };
    else if (batchId) params = { ...filters, batch_id: batchId };
    else throw new CliUsageError("Provide --mailbox-id, --client-reference or --batch-id.");
    writeJson(out, await client.messages.list(params));
    return;
  }
  if (subcommand === "analytics") {
    writeJson(
      out,
      await client.messages.listAnalytics({
        updated_after: getString(parsed.options, "updated-after"),
        updated_before: getString(parsed.options, "updated-before"),
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "reply") {
    const messageId = requirePositional(parsed.positional, 2, "message id");
    writeSendResult(
      out,
      await client.messages.reply(
        messageId,
        await replyToMessageParams(
          client,
          parsed.options,
          async () =>
            getString(parsed.options, "mailbox-id") ??
            (await client.messages.get(messageId)).mailbox_id ??
            undefined,
        ),
      ),
      parsed.options,
    );
    return;
  }
  if (subcommand === "invitation" && parsed.positional[2] === "respond") {
    const response = getEnum(parsed.options, "response", [
      "accepted",
      "tentative",
      "declined",
    ] as const);
    if (!response) {
      throw new CliUsageError("--response must be one of: accepted, tentative, declined.");
    }
    writeJson(
      out,
      await client.messages.respondToInvitation(
        requirePositional(parsed.positional, 3, "message id"),
        { response },
      ),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.messages.get(requirePositional(parsed.positional, 2, "message id")),
    );
    return;
  }
  throw new CliUsageError("Unknown messages command.");
}

async function runThreads(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    const mailboxId = getString(parsed.options, "mailbox-id");
    const batchId = getString(parsed.options, "batch-id");
    const filters = {
      attention_state: getEnumList(
        parsed.options,
        "attention-state",
        INBOX_THREAD_ATTENTION_STATES,
      ),
      after: getString(parsed.options, "after"),
      before: getString(parsed.options, "before"),
      cursor: getString(parsed.options, "cursor"),
      limit: getNumber(parsed.options, "limit"),
    };
    if (mailboxId) {
      writeJson(
        out,
        await client.threads.list({ ...filters, mailbox_id: mailboxId, batch_id: batchId }),
      );
      return;
    }
    if (!batchId) throw new CliUsageError("Provide --mailbox-id or --batch-id.");
    writeJson(out, await client.threads.list({ ...filters, batch_id: batchId }));
    return;
  }
  throw new CliUsageError("Unknown threads command.");
}

async function runScheduledMessages(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.scheduledMessages.list({
        include_held: getBoolean(parsed.options, "include-held"),
        include_cancelled: getBoolean(parsed.options, "include-cancelled"),
        search: getString(parsed.options, "search"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  const messageId = requirePositional(parsed.positional, 2, "message id");
  if (subcommand === "get") {
    writeJson(out, await client.scheduledMessages.get(messageId));
    return;
  }
  if (subcommand === "cancel") {
    await client.scheduledMessages.cancel(messageId);
    writeJson(out, { ok: true, id: messageId });
    return;
  }
  if (subcommand === "update") {
    const cancellation = cancelIfRepliedParam(parsed.options);
    const editsMessage = [
      "to",
      "cc",
      "bcc",
      "subject",
      "text",
      "html",
      "scheduled-at",
      "attach",
      "staged-attachment-id",
    ].some((option) => parsed.options[option] !== undefined);
    if (cancellation.cancel_if_replied !== undefined && !editsMessage) {
      writeJson(
        out,
        await client.scheduledMessages.update(messageId, {
          cancel_if_replied: cancellation.cancel_if_replied,
        }),
      );
      return;
    }
    const to = messageRecipients(parsed.options, "to");
    const cc = messageRecipients(parsed.options, "cc");
    const bcc = messageRecipients(parsed.options, "bcc");
    const text = getString(parsed.options, "text");
    const html = getString(parsed.options, "html");
    if (to.length === 0) throw new CliUsageError("Provide at least one --to recipient.");
    if (!text && !html) throw new CliUsageError("Provide --text or --html.");
    const attachedIds = await stageAttachOption(
      client,
      async () => (await client.scheduledMessages.get(messageId)).mailbox_id,
      parsed.options,
    );
    const update: UpdateScheduledMessageParams = {
      to,
      ...(cc.length > 0 ? { cc } : {}),
      ...(bcc.length > 0 ? { bcc } : {}),
      subject: getRequiredString(parsed.options, "subject"),
      ...(text ? { text } : {}),
      ...(html ? { html } : {}),
      ...withStagedIds(parsed.options, attachedIds),
      ...cancellation,
      scheduled_at: getRequiredString(parsed.options, "scheduled-at"),
    };
    writeJson(out, await client.scheduledMessages.update(messageId, update));
    return;
  }
  throw new CliUsageError("Unknown scheduled-messages command.");
}

async function runEventQueues(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.eventQueues.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const description = getString(parsed.options, "description");
    const mailboxIds = optionalIdList(parsed.options, "mailbox-id");
    const domainIds = optionalIdList(parsed.options, "domain-id");
    const includeReplyText = getBoolean(parsed.options, "include-reply-text");
    const authenticatedSendersOnly = getBoolean(parsed.options, "authenticated-senders-only");
    const allowedSenders = webhookAllowedSenders(parsed.options);
    writeJson(
      out,
      await client.eventQueues.create({
        events: webhookEvents(parsed.options),
        ...(description ? { description } : {}),
        ...(mailboxIds !== undefined ? { mailbox_ids: mailboxIds } : {}),
        ...(domainIds !== undefined ? { domain_ids: domainIds } : {}),
        ...(includeReplyText !== undefined ? { include_reply_text: includeReplyText } : {}),
        ...(authenticatedSendersOnly !== undefined
          ? { authenticated_senders_only: authenticatedSendersOnly }
          : {}),
        ...(allowedSenders !== undefined ? { allowed_senders: allowedSenders } : {}),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.eventQueues.get(requirePositional(parsed.positional, 2, "event queue id")),
    );
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "event queue id");
    await client.eventQueues.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  if (subcommand === "events") {
    writeJson(
      out,
      await client.eventQueues.listEvents(
        requirePositional(parsed.positional, 2, "event queue id"),
        { limit: getNumber(parsed.options, "limit") },
      ),
    );
    return;
  }
  if (subcommand === "ack") {
    const id = requirePositional(parsed.positional, 2, "event queue id");
    const eventIds = parsed.positional.slice(3);
    if (eventIds.length === 0) throw new CliUsageError("Provide at least one event id.");
    writeJson(out, await client.eventQueues.ack(id, eventIds));
    return;
  }
  throw new CliUsageError("Unknown event-queues command.");
}

async function runWebhooks(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.webhooks.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const description = getString(parsed.options, "description");
    const authorization = webhookWriteOnlyOption(parsed.options, "authorization");
    const standardWebhooksSecret = webhookWriteOnlyOption(
      parsed.options,
      "standard-webhooks-secret",
    );
    const includeReplyText = getBoolean(parsed.options, "include-reply-text");
    const authenticatedSendersOnly = getBoolean(parsed.options, "authenticated-senders-only");
    const allowedSenders = webhookAllowedSenders(parsed.options);
    writeJson(
      out,
      await client.webhooks.create({
        url: getRequiredString(parsed.options, "url"),
        events: webhookEvents(parsed.options),
        ...(description ? { description } : {}),
        ...(authorization !== undefined ? { authorization } : {}),
        ...(standardWebhooksSecret !== undefined
          ? { standard_webhooks_secret: standardWebhooksSecret }
          : {}),
        ...(includeReplyText !== undefined ? { include_reply_text: includeReplyText } : {}),
        ...(authenticatedSendersOnly !== undefined
          ? { authenticated_senders_only: authenticatedSendersOnly }
          : {}),
        ...(allowedSenders !== undefined ? { allowed_senders: allowedSenders } : {}),
      }),
    );
    return;
  }
  if (subcommand === "update") {
    const webhookId = requirePositional(parsed.positional, 2, "webhook id");
    writeJson(out, await client.webhooks.update(webhookId, webhookUpdateParams(parsed.options)));
    return;
  }
  if (subcommand === "test") {
    writeJson(
      out,
      await client.webhooks.test(requirePositional(parsed.positional, 2, "webhook id")),
    );
    return;
  }
  if (subcommand === "deliveries") {
    writeJson(
      out,
      await client.webhooks.listDeliveries(
        requirePositional(parsed.positional, 2, "webhook id"),
        webhookDeliveryParams(parsed.options),
      ),
    );
    return;
  }
  if (subcommand === "replay-delivery") {
    const idempotencyKey = getString(parsed.options, "idempotency-key");
    writeJson(
      out,
      await client.webhooks.replayDelivery(
        requirePositional(parsed.positional, 2, "webhook id"),
        requirePositional(parsed.positional, 3, "delivery id"),
        idempotencyKey ? { idempotencyKey } : undefined,
      ),
    );
    return;
  }
  throw new CliUsageError("Unknown webhooks command.");
}

async function runMembers(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.members.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }

  if (subcommand === "invite") {
    const idempotencyKey = getString(parsed.options, "idempotency-key");
    writeJson(
      out,
      await client.members.invite(
        inviteMemberParams(parsed),
        idempotencyKey ? { idempotencyKey } : undefined,
      ),
    );
    return;
  }
  if (subcommand === "invitations") {
    const command = requirePositional(parsed.positional, 2, "invitations command");
    if (command === "list") {
      writeJson(out, await client.members.listInvitations());
      return;
    }
    if (command === "cancel" || command === "approve" || command === "reject") {
      const invitationId = requirePositional(parsed.positional, 3, "invitation id");
      if (command === "approve") await client.members.approveInvitation(invitationId);
      else if (command === "reject") await client.members.rejectInvitation(invitationId);
      else await client.members.cancelInvitation(invitationId);
      writeJson(out, { ok: true, id: invitationId });
      return;
    }
    throw new CliUsageError("Unknown members invitations command.");
  }
  if (subcommand === "mailboxes") {
    const command = requirePositional(parsed.positional, 2, "mailboxes command");
    const memberId = requirePositional(parsed.positional, 3, "member id");
    const mailboxId = requirePositional(parsed.positional, 4, "mailbox id");
    if (command === "grant") {
      writeJson(out, await client.members.grantMailboxAccess(memberId, mailboxId));
      return;
    }
    if (command === "revoke") {
      writeJson(out, await client.members.revokeMailboxAccess(memberId, mailboxId));
      return;
    }
    throw new CliUsageError("Unknown members mailboxes command.");
  }
  if (subcommand === "manage-only") {
    const memberId = requirePositional(parsed.positional, 2, "member id");
    const state = requirePositional(parsed.positional, 3, "on or off");
    if (state !== "on" && state !== "off") throw new CliUsageError("Use on or off.");
    writeJson(out, await client.members.setManageOnly(memberId, { manage_only: state === "on" }));
    return;
  }

  const memberId = requirePositional(parsed.positional, 2, "member id");
  if (subcommand === "get") {
    writeJson(out, await client.members.get(memberId));
    return;
  }
  throw new CliUsageError("Unknown members command.");
}

const INVITATION_ROLES = ["admin", "member"] as const;

function inviteMemberParams(parsed: ParsedArgs): InviteMemberParams {
  const email = requirePositional(parsed.positional, 2, "email");
  const rawRole = getRequiredString(parsed.options, "role");
  const role = INVITATION_ROLES.find((candidate) => candidate === rawRole);
  if (!role) throw new CliUsageError("--role must be admin or member.");
  const allMailboxes = getBoolean(parsed.options, "all-mailboxes") === true;
  const mailboxIds = getStringList(parsed.options, "mailbox");
  if (allMailboxes && mailboxIds.length > 0) {
    throw new CliUsageError("Use either --all-mailboxes or --mailbox, not both.");
  }
  const newsletterEditor = getBoolean(parsed.options, "newsletter-editor") === true;
  if (newsletterEditor && role !== "member") {
    throw new CliUsageError("--newsletter-editor applies to the member role only.");
  }
  const manageOnly = getBoolean(parsed.options, "manage-only") === true;
  if (manageOnly && (role !== "admin" || allMailboxes || mailboxIds.length > 0)) {
    throw new CliUsageError(
      "--manage-only applies to the admin role only, without --all-mailboxes or --mailbox.",
    );
  }
  return {
    email,
    role,
    ...(allMailboxes ? { mailbox_access: "all" } : {}),
    ...(mailboxIds.length > 0 ? { mailbox_ids: mailboxIds } : {}),
    ...(newsletterEditor ? { newsletter_role: "editor" } : {}),
    ...(manageOnly ? { manage_only: true } : {}),
  };
}

async function runTransactionalDomains(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(out, await client.transactionalDomains.list());
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.transactionalDomains.create({
        root_domain: getRequiredString(parsed.options, "root-domain"),
        subdomain: getRequiredString(parsed.options, "subdomain"),
      }),
    );
    return;
  }
  if (subcommand === "get" || subcommand === "verify") {
    const id = requirePositional(parsed.positional, 2, "transactional domain id");
    const domain =
      subcommand === "get"
        ? await client.transactionalDomains.get(id)
        : await client.transactionalDomains.verify(id);
    writeJson(out, domain);
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "transactional domain id");
    await client.transactionalDomains.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown transactional-domains command.");
}

const TRANSACTIONAL_SENDER_STATES = ["active", "disabled"] as const;

async function runTransactionalSenders(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.transactionalSenders.list({
        domain_id: getString(parsed.options, "domain-id"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.transactionalSenders.create({
        domain_id: getRequiredString(parsed.options, "domain-id"),
        mailbox_id: getRequiredString(parsed.options, "mailbox-id"),
        local_part: getRequiredString(parsed.options, "local-part"),
        display_name: getRequiredString(parsed.options, "display-name"),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    const id = requirePositional(parsed.positional, 2, "transactional sender id");
    writeJson(out, await client.transactionalSenders.get(id));
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "transactional sender id");
    const params = {
      state: getEnum(parsed.options, "state", TRANSACTIONAL_SENDER_STATES),
      mailbox_id: getString(parsed.options, "mailbox-id"),
      refuse_disposable: getBoolean(parsed.options, "refuse-disposable"),
    };
    if (
      params.state === undefined &&
      params.mailbox_id === undefined &&
      params.refuse_disposable === undefined
    ) {
      throw new CliUsageError("Provide --state, --mailbox-id or --refuse-disposable.");
    }
    writeJson(out, await client.transactionalSenders.update(id, params));
    return;
  }
  throw new CliUsageError("Unknown transactional-senders command.");
}

async function runSmtpCredentials(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(out, await client.smtpCredentials.list({ from: getString(parsed.options, "from") }));
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.smtpCredentials.create({
        from: getRequiredString(parsed.options, "from"),
        name: getRequiredString(parsed.options, "name"),
      }),
    );
    return;
  }
  if (subcommand === "revoke") {
    const id = requirePositional(parsed.positional, 2, "SMTP credential id");
    await client.smtpCredentials.revoke(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown smtp-credentials command.");
}

const SUPPRESSION_SCOPES = ["all", "marketing", "transactional", "mailbox"] as const;
const CREATE_SUPPRESSION_SCOPES = ["all", "marketing"] as const;
const SUPPRESSION_LIST_REASONS = [
  "hard_bounce",
  "complaint",
  "manual",
  "soft_bounce",
  "unsubscribe",
] as const;

async function runSuppressions(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "add") {
    const scope = getEnum(parsed.options, "scope", CREATE_SUPPRESSION_SCOPES);
    writeJson(
      out,
      await client.suppressions.create({
        email: requirePositional(parsed.positional, 2, "email"),
        ...(scope ? { scope } : {}),
      }),
    );
    return;
  }
  if (subcommand === "list") {
    writeJson(
      out,
      await client.suppressions.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
        scope: getEnum(parsed.options, "scope", SUPPRESSION_SCOPES),
        reason: getEnum(parsed.options, "reason", SUPPRESSION_LIST_REASONS),
        email: getString(parsed.options, "email"),
      }),
    );
    return;
  }
  if (subcommand === "remove") {
    const email = requirePositional(parsed.positional, 2, "email");
    const removal = await client.suppressions.remove(email);
    writeJson(out, removal ?? { ok: true, email });
    return;
  }
  if (subcommand === "remove-batch") {
    const emails = parsed.positional.slice(2);
    if (emails.length === 0) throw new CliUsageError("Missing email.");
    writeJson(out, await client.suppressions.removeBatch({ emails }));
    return;
  }
  if (subcommand === "resubscribe") {
    const email = requirePositional(parsed.positional, 2, "email");
    writeJson(
      out,
      await client.suppressions.resubscribe(email, {
        consent_source: getRequiredString(parsed.options, "consent-source"),
      }),
    );
    return;
  }
  throw new CliUsageError("Unknown suppressions command.");
}

function isCustomerFields(value: unknown): value is NonNullable<UpsertCustomerParams["fields"]> {
  return (
    isJsonObject(value) &&
    Object.values(value).every(
      (item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean",
    )
  );
}

async function customerProfileParams(
  options: ParsedArgs["options"],
): Promise<UpsertCustomerParams> {
  const emails = getStringList(options, "email");
  const domains = getStringList(options, "domain");
  const rawFields = getString(options, "fields");
  const fields = rawFields === undefined ? undefined : await readJsonInput(rawFields);
  if (fields !== undefined && !isCustomerFields(fields)) {
    throw new CliUsageError(
      "--fields must be a JSON object of string, number or boolean values, or @path/to/file.json.",
    );
  }
  const serviceLevelId = getString(options, "service-level-id");
  const clearServiceLevel = getBoolean(options, "clear-service-level") === true;
  if (serviceLevelId !== undefined && clearServiceLevel) {
    throw new CliUsageError("Use either --service-level-id or --clear-service-level, not both.");
  }
  const tagFlag = optionValue(options, "tag");
  if (typeof tagFlag === "boolean") throw new CliUsageError("Missing value for --tag.");
  const tags = tagFlag === undefined ? undefined : getStringList(options, "tag");
  const clearTags = getBoolean(options, "clear-tags") === true;
  if (tags !== undefined && clearTags) {
    throw new CliUsageError("Use --tag or --clear-tags, not both.");
  }
  const name = getString(options, "name");
  const company = getString(options, "company");
  const notes = await readTextInput(getString(options, "notes"));
  return {
    ...(name !== undefined ? { name } : {}),
    ...(company !== undefined ? { company } : {}),
    ...(notes !== undefined ? { notes } : {}),
    ...(serviceLevelId !== undefined ? { service_level_id: serviceLevelId } : {}),
    ...(clearServiceLevel ? { service_level_id: null } : {}),
    ...(fields !== undefined ? { fields } : {}),
    ...(tags !== undefined ? { tags } : {}),
    ...(clearTags ? { tags: [] } : {}),
    ...(emails.length > 0 || domains.length > 0
      ? {
          identifiers: [
            ...emails.map((value) => ({ kind: "email" as const, value })),
            ...domains.map((value) => ({ kind: "domain" as const, value })),
          ],
        }
      : {}),
  };
}

async function runCustomers(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.customers.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
        email: getString(parsed.options, "email"),
        domain: getString(parsed.options, "domain"),
        external_source: getString(parsed.options, "external-source"),
        external_id: getString(parsed.options, "external-id"),
        q: getString(parsed.options, "q"),
        tag: getString(parsed.options, "tag"),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.customers.get(requirePositional(parsed.positional, 2, "customer-id")),
    );
    return;
  }
  if (subcommand === "create") {
    writeJson(out, await client.customers.create(await customerProfileParams(parsed.options)));
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "customer-id");
    writeJson(out, await client.customers.update(id, await customerProfileParams(parsed.options)));
    return;
  }
  if (subcommand === "upsert") {
    const source = requirePositional(parsed.positional, 2, "source");
    const externalId = requirePositional(parsed.positional, 3, "external-id");
    const url = getString(parsed.options, "url");
    writeJson(
      out,
      await client.customers.upsertByExternalId(source, externalId, {
        ...(await customerProfileParams(parsed.options)),
        ...(url !== undefined ? { url } : {}),
      }),
    );
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "customer-id");
    await client.customers.remove(id);
    writeJson(out, { ok: true, id });
    return;
  }
  if (subcommand === "reply-times") {
    writeJson(out, await client.customers.listServiceLevels());
    return;
  }
  if (subcommand === "fields") {
    writeJson(out, await client.customers.listFields());
    return;
  }
  throw new CliUsageError("Unknown customers command.");
}

async function templateCreateParams(options: ParsedArgs["options"]): Promise<CreateTemplateParams> {
  const html = await readTextInput(getString(options, "html"));
  const text = await readTextInput(getString(options, "text"));
  const fallbacks = getKeyValues(options, "fallback");
  const publish = getBoolean(options, "publish");
  if (!html && !text) throw new CliUsageError("Provide --html or --text.");
  return {
    name: getRequiredString(options, "name"),
    subject: getRequiredString(options, "subject"),
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
    ...(fallbacks ? { fallbacks } : {}),
    ...(publish !== undefined ? { publish } : {}),
  };
}

async function templateBodyUpdate(
  options: ParsedArgs["options"],
  key: "html" | "text",
): Promise<string | null | undefined> {
  const value = await readTextInput(getString(options, key));
  const clear = getBoolean(options, `clear-${key}`) === true;
  if (value !== undefined && clear) {
    throw new CliUsageError(`Use either --${key} or --clear-${key}, not both.`);
  }
  return clear ? null : value;
}

async function templateUpdateParams(options: ParsedArgs["options"]): Promise<UpdateTemplateParams> {
  const name = getString(options, "name");
  const subject = getString(options, "subject");
  const html = await templateBodyUpdate(options, "html");
  const text = await templateBodyUpdate(options, "text");
  const fallbacks = getKeyValues(options, "fallback");
  const clearFallbacks = getBoolean(options, "clear-fallbacks") === true;
  if (fallbacks && clearFallbacks) {
    throw new CliUsageError("Use either --fallback or --clear-fallbacks, not both.");
  }
  const params: UpdateTemplateParams = {
    ...(name !== undefined ? { name } : {}),
    ...(subject !== undefined ? { subject } : {}),
    ...(html !== undefined ? { html } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(fallbacks ? { fallbacks } : clearFallbacks ? { fallbacks: {} } : {}),
  };
  if (
    name === undefined &&
    subject === undefined &&
    html === undefined &&
    text === undefined &&
    params.fallbacks === undefined
  ) {
    throw new CliUsageError("Provide at least one field to change.");
  }
  return params;
}

function templateVersionPositional(positional: readonly string[]): number {
  const raw = requirePositional(positional, 3, "version");
  const version = Number(raw);
  if (!Number.isInteger(version) || version < 1) {
    throw new CliUsageError("Version must be a positive integer.");
  }
  return version;
}

async function runTemplates(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    writeJson(
      out,
      await client.templates.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    writeJson(out, await client.templates.create(await templateCreateParams(parsed.options)));
    return;
  }
  const id = requirePositional(parsed.positional, 2, "template id");
  if (subcommand === "get") {
    writeJson(out, await client.templates.get(id));
    return;
  }
  if (subcommand === "update") {
    writeJson(out, await client.templates.update(id, await templateUpdateParams(parsed.options)));
    return;
  }
  if (subcommand === "delete") {
    await client.templates.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  if (subcommand === "publish") {
    writeJson(out, await client.templates.publish(id));
    return;
  }
  if (subcommand === "render") {
    const variables = getKeyValues(parsed.options, "var");
    const version = getNumber(parsed.options, "template-version");
    writeJson(
      out,
      await client.templates.render(id, {
        ...(variables ? { variables } : {}),
        ...(version !== undefined ? { version } : {}),
      }),
    );
    return;
  }
  if (subcommand === "versions") {
    writeJson(
      out,
      await client.templates.listVersions(id, {
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "version") {
    writeJson(
      out,
      await client.templates.getVersion(id, templateVersionPositional(parsed.positional)),
    );
    return;
  }
  if (subcommand === "restore") {
    writeJson(
      out,
      await client.templates.restoreVersion(id, templateVersionPositional(parsed.positional)),
    );
    return;
  }
  throw new CliUsageError("Unknown templates command.");
}

const SUBSCRIBER_STATUS_VALUES = [
  "subscribed",
  "pending",
  "unsubscribed",
  "bounced",
  "complained",
  "suppressed",
  "transactional_only",
  "dormant",
] as const;

function subscriberListParams(options: ParsedArgs["options"]): ListSubscribersParams {
  const email = getString(options, "email");
  const statusRaw = getString(options, "status");
  const status = statusRaw ? SUBSCRIBER_STATUS_VALUES.find((s) => s === statusRaw) : undefined;
  if (statusRaw && !status) {
    throw new CliUsageError(`Invalid --status: ${statusRaw}.`);
  }
  return {
    cursor: getString(options, "cursor"),
    limit: getNumber(options, "limit"),
    ...(status ? { status } : {}),
    ...(email ? { email } : {}),
  };
}

function isOptionalNullableString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

function isMergeFields(value: unknown): value is MergeFields {
  return (
    isJsonObject(value) &&
    Object.values(value).every(
      (field) => field === null || ["string", "number", "boolean"].includes(typeof field),
    )
  );
}

function isAddSubscriberParams(value: unknown): value is AddSubscriberParams {
  return (
    isJsonObject(value) &&
    typeof value["email_address"] === "string" &&
    isOptionalNullableString(value["display_name"]) &&
    isOptionalNullableString(value["consent_source"]) &&
    isOptionalNullableString(value["consent_ip"]) &&
    isOptionalNullableString(value["signup_source"]) &&
    (value["merge_fields"] === undefined || isMergeFields(value["merge_fields"]))
  );
}

async function batchSubscribersInput(parsed: ParsedArgs): Promise<AddSubscriberParams[]> {
  const json = await readJsonInput(getString(parsed.options, "subscribers"));
  const emails = parsed.positional.slice(4);
  if (json !== undefined && emails.length > 0) {
    throw new CliUsageError("Pass emails or --subscribers, not both.");
  }
  let rows: AddSubscriberParams[];
  if (json === undefined) {
    rows = emails.map((email) => ({ email_address: email }));
  } else if (Array.isArray(json) && json.every(isAddSubscriberParams)) {
    rows = json;
  } else {
    throw new CliUsageError(
      "--subscribers must be a JSON array of { email_address, display_name?, merge_fields?, consent_source?, consent_ip?, signup_source? } objects.",
    );
  }
  if (rows.length === 0)
    throw new CliUsageError("Missing subscribers: pass emails or --subscribers.");
  const consentSource = getString(parsed.options, "consent-source");
  return consentSource
    ? rows.map((row) => ({ ...row, consent_source: row.consent_source ?? consentSource }))
    : rows;
}

async function runSubscribers(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const action = parsed.positional[2];
  const audienceId = requirePositional(parsed.positional, 3, "audience id");
  if (action === "list") {
    writeJson(
      out,
      await client.audiences.subscribers.list(audienceId, subscriberListParams(parsed.options)),
    );
    return;
  }
  if (action === "add") {
    const name = getString(parsed.options, "name");
    const consentSource = getString(parsed.options, "consent-source");
    const consentIp = getString(parsed.options, "consent-ip");
    const signupSource = getString(parsed.options, "signup-source");
    writeJson(
      out,
      await client.audiences.subscribers.add(audienceId, {
        email_address: requirePositional(parsed.positional, 4, "email"),
        ...(name ? { display_name: name } : {}),
        ...(consentSource ? { consent_source: consentSource } : {}),
        ...(consentIp ? { consent_ip: consentIp } : {}),
        ...(signupSource ? { signup_source: signupSource } : {}),
      }),
    );
    return;
  }
  if (action === "add-batch") {
    const dryRun = getBoolean(parsed.options, "dry-run");
    writeJson(
      out,
      await client.audiences.subscribers.addBatch(audienceId, {
        subscribers: await batchSubscribersInput(parsed),
        ...(dryRun ? { dry_run: true } : {}),
      }),
    );
    return;
  }
  if (action === "get") {
    writeJson(
      out,
      await client.audiences.subscribers.get(
        audienceId,
        requirePositional(parsed.positional, 4, "subscriber id"),
      ),
    );
    return;
  }
  if (action === "by-email") {
    writeJson(
      out,
      await client.audiences.subscribers.getByEmail(
        audienceId,
        requirePositional(parsed.positional, 4, "email"),
      ),
    );
    return;
  }
  if (action === "update") {
    const subscriberId = requirePositional(parsed.positional, 4, "subscriber id");
    const name = getString(parsed.options, "name");
    writeJson(
      out,
      await client.audiences.subscribers.update(audienceId, subscriberId, {
        ...(name ? { display_name: name } : {}),
      }),
    );
    return;
  }
  if (action === "unsubscribe") {
    const scope = getEnum(parsed.options, "scope", UNSUBSCRIBE_SCOPES);
    writeJson(
      out,
      await client.audiences.subscribers.unsubscribe(
        audienceId,
        requirePositional(parsed.positional, 4, "subscriber id"),
        scope ? { scope } : undefined,
      ),
    );
    return;
  }
  if (action === "resubscribe") {
    writeJson(
      out,
      await client.audiences.subscribers.resubscribe(
        audienceId,
        requirePositional(parsed.positional, 4, "subscriber id"),
        { consent_source: getRequiredString(parsed.options, "consent-source") },
      ),
    );
    return;
  }
  if (action === "resend-confirmation") {
    const subscriberIds = getStringList(parsed.options, "subscriber");
    writeJson(
      out,
      await client.audiences.subscribers.resendConfirmation(
        audienceId,
        subscriberIds.length > 0 ? { subscriber_ids: subscriberIds } : {},
      ),
    );
    return;
  }
  if (action === "remove") {
    const subscriberId = requirePositional(parsed.positional, 4, "subscriber id");
    await client.audiences.subscribers.remove(audienceId, subscriberId);
    writeJson(out, { ok: true, id: subscriberId });
    return;
  }
  throw new CliUsageError("Unknown audiences subscribers command.");
}

function audienceFeedUpdateParams(options: ParsedArgs["options"]): UpdateAudienceFeedParams {
  const enabled = getBoolean(options, "enabled");
  const title = getString(options, "title");
  const subtitle = getString(options, "subtitle");
  const siteUrl = getString(options, "site-url");
  const canonicalUrl = getString(options, "canonical-url");
  const authorName = getString(options, "author-name");
  const iconUrl = getString(options, "icon-url");
  const entryLimit = getNumber(options, "entry-limit");
  if (entryLimit !== undefined && (entryLimit < 10 || entryLimit > 100)) {
    throw new CliUsageError("--entry-limit must be between 10 and 100.");
  }
  if (
    enabled === undefined &&
    title === undefined &&
    subtitle === undefined &&
    siteUrl === undefined &&
    canonicalUrl === undefined &&
    authorName === undefined &&
    iconUrl === undefined &&
    entryLimit === undefined
  ) {
    throw new CliUsageError("Provide at least one feed setting to update.");
  }
  return {
    ...(enabled !== undefined ? { enabled } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(siteUrl !== undefined ? { site_url: siteUrl } : {}),
    ...(canonicalUrl !== undefined ? { canonical_url: canonicalUrl } : {}),
    ...(authorName !== undefined ? { author_name: authorName } : {}),
    ...(iconUrl !== undefined ? { icon_url: iconUrl } : {}),
    ...(entryLimit !== undefined ? { entry_limit: entryLimit } : {}),
  };
}

async function runAudienceFeed(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const action = parsed.positional[2];
  const audienceId = requirePositional(parsed.positional, 3, "audience id");
  if (action === "get") {
    writeJson(out, await client.audiences.feeds.get(audienceId));
    return;
  }

  const idempotencyKey = getString(parsed.options, "idempotency-key");
  const methodOptions = idempotencyKey ? { idempotencyKey } : undefined;
  if (action === "update") {
    writeJson(
      out,
      await client.audiences.feeds.update(
        audienceId,
        audienceFeedUpdateParams(parsed.options),
        methodOptions,
      ),
    );
    return;
  }
  if (action === "rotate") {
    writeJson(out, await client.audiences.feeds.rotate(audienceId, methodOptions));
    return;
  }
  if (action === "revoke") {
    writeJson(out, await client.audiences.feeds.revoke(audienceId, methodOptions));
    return;
  }
  throw new CliUsageError("Unknown audiences feed command.");
}

async function newsletterEmailParams(
  options: ParsedArgs["options"],
): Promise<SaveNewsletterFlowEmailParams> {
  const subject = getString(options, "subject");
  const previewText = getString(options, "preview-text");
  const senderIdentityId = getString(options, "sender-identity-id");
  const stylingMode = parseStylingMode(options);
  const trackEngagement = getBoolean(options, "track-engagement");
  const addUtmTags = getBoolean(options, "add-utm-tags");
  const blocksInput = getString(options, "blocks");
  const blocks = blocksInput ? await readNewsletterBlocks(blocksInput) : undefined;
  const contentMarkdown = await readNewsletterMarkdown(options);
  return {
    ...(subject !== undefined ? { subject } : {}),
    ...(previewText !== undefined ? { preview_text: previewText } : {}),
    ...(blocks ? { blocks } : {}),
    ...(contentMarkdown !== undefined ? { content_markdown: contentMarkdown } : {}),
    ...(senderIdentityId !== undefined ? { sender_identity_id: senderIdentityId } : {}),
    ...(stylingMode !== undefined ? { styling_mode: stylingMode } : {}),
    ...(trackEngagement !== undefined ? { track_engagement: trackEngagement } : {}),
    ...(addUtmTags !== undefined ? { add_utm_tags: addUtmTags } : {}),
  };
}

async function welcomeStepParams(options: ParsedArgs["options"]): Promise<UpdateWelcomeStepParams> {
  const waitMinutes = getNumber(options, "wait-minutes");
  if (waitMinutes !== undefined && (!Number.isInteger(waitMinutes) || waitMinutes < 0)) {
    throw new CliUsageError("--wait-minutes must be a whole number of minutes, 0 or more.");
  }
  const condition = parseWelcomeCondition(options);
  return {
    ...(await newsletterEmailParams(options)),
    ...(waitMinutes !== undefined ? { wait_minutes: waitMinutes } : {}),
    ...(condition !== undefined ? { condition } : {}),
  };
}

async function runAudienceWelcome(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const action = parsed.positional[2];
  const audienceId = requirePositional(parsed.positional, 3, "audience id");
  if (action === "get") {
    writeJson(out, await client.audiences.welcomeSequence.get(audienceId));
    return;
  }
  const idempotencyKey = getString(parsed.options, "idempotency-key");
  const methodOptions = idempotencyKey ? { idempotencyKey } : undefined;
  if (action === "enable" || action === "disable") {
    writeJson(
      out,
      await client.audiences.welcomeSequence.update(
        audienceId,
        { enabled: action === "enable" },
        methodOptions,
      ),
    );
    return;
  }
  if (action === "add-step") {
    const params = await welcomeStepParams(parsed.options);
    if (!params.subject) throw new CliUsageError("--subject is required.");
    if (!params.blocks?.length && !params.content_markdown?.trim()) {
      throw new CliUsageError("Provide --blocks or --markdown.");
    }
    writeJson(
      out,
      await client.audiences.welcomeSequence.createStep(
        audienceId,
        { ...params, subject: params.subject },
        methodOptions,
      ),
    );
    return;
  }
  const stepId = requirePositional(parsed.positional, 4, "step id");
  if (action === "update-step") {
    const params = await welcomeStepParams(parsed.options);
    if (Object.keys(params).length === 0) {
      throw new CliUsageError("Provide at least one field to update.");
    }
    writeJson(
      out,
      await client.audiences.welcomeSequence.updateStep(audienceId, stepId, params, methodOptions),
    );
    return;
  }
  if (action === "remove-step") {
    writeJson(
      out,
      await client.audiences.welcomeSequence.deleteStep(audienceId, stepId, methodOptions),
    );
    return;
  }
  throw new CliUsageError("Unknown audiences welcome command.");
}

async function runAudienceSegments(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const action = parsed.positional[2];
  const audienceId = requirePositional(parsed.positional, 3, "audience id");
  if (action === "list") {
    writeJson(out, await client.audiences.segments.list(audienceId));
    return;
  }
  const idempotencyKey = getString(parsed.options, "idempotency-key");
  const methodOptions = idempotencyKey ? { idempotencyKey } : undefined;
  if (action === "create") {
    writeJson(
      out,
      await client.audiences.segments.create(
        audienceId,
        {
          name: getRequiredString(parsed.options, "name"),
          definition: await segmentDefinition(getRequiredString(parsed.options, "definition")),
        },
        methodOptions,
      ),
    );
    return;
  }
  const segmentId = requirePositional(parsed.positional, 4, "segment id");
  if (action === "get") {
    writeJson(out, await client.audiences.segments.get(audienceId, segmentId));
    return;
  }
  if (action === "update") {
    const name = getString(parsed.options, "name");
    const definitionInput = getString(parsed.options, "definition");
    if (name === undefined && definitionInput === undefined) {
      throw new CliUsageError("Provide --name, --definition, or both.");
    }
    const definition =
      definitionInput === undefined ? undefined : await segmentDefinition(definitionInput);
    writeJson(
      out,
      await client.audiences.segments.update(
        audienceId,
        segmentId,
        {
          ...(name !== undefined ? { name } : {}),
          ...(definition ? { definition } : {}),
        },
        methodOptions,
      ),
    );
    return;
  }
  if (action === "delete") {
    await client.audiences.segments.delete(audienceId, segmentId);
    writeJson(out, { ok: true, id: segmentId });
    return;
  }
  throw new CliUsageError("Unknown audiences segments command.");
}

const NEWSLETTER_DESIGN_SECTIONS = [
  "brand",
  "colors",
  "type",
  "shape",
  "components",
  "header",
  "footer",
] as const;

function isNewsletterDesign(value: unknown): value is NewsletterDesign {
  return (
    isJsonObject(value) &&
    NEWSLETTER_DESIGN_SECTIONS.every((section) => isJsonObject(value[section])) &&
    typeof value["darkMode"] === "boolean"
  );
}

async function readNewsletterDesign(value: string): Promise<NewsletterDesign> {
  const design = await readJsonInput(value);
  if (!isNewsletterDesign(design)) {
    throw new CliUsageError(
      `--design must be a newsletter design object with ${NEWSLETTER_DESIGN_SECTIONS.join(", ")} and darkMode.`,
    );
  }
  return design;
}

const DESIGN_PRESETS = [
  "classic",
  "modern",
  "editorial",
  "brutalist",
  "minimal",
  "bold",
] as const satisfies readonly NewsletterDesignPresetId[];
const PREVIEW_VIEWS = [
  "desktop",
  "phone",
  "dark",
] as const satisfies readonly NewsletterImageView[];

function previewViews(options: ParsedArgs["options"]): NewsletterImageView[] | undefined {
  return getEnumList(options, "views", PREVIEW_VIEWS);
}

async function savePreviewImages(
  images: readonly NewsletterPreviewImage[],
  name: string,
  options: ParsedArgs["options"],
): Promise<(Omit<NewsletterPreviewImage, "data"> & { readonly path: string })[]> {
  if (images.length === 0) return [];
  const directory = getString(options, "output-dir") ?? processCwd();
  await mkdir(directory, { recursive: true });
  const saved = [];
  for (const { data, ...image } of images) {
    const part = image.parts > 1 ? `-${image.part}` : "";
    const extension = image.mime_type === "image/png" ? "png" : "jpg";
    const path = join(directory, `${name}-${image.view}${part}.${extension}`);
    await saveFilesDownload(path, Buffer.from(data, "base64"), true);
    saved.push({ ...image, path });
  }
  return saved;
}

async function websiteChanges(value: string): Promise<UpdateNewsletterWebsiteParams> {
  const changes = await readJsonInput(value);
  assertJsonShape(
    websiteChangesSchema,
    changes,
    "--changes",
    "--changes must be a JSON object with the website fields to change, such as title, author or design.",
  );
  return changes;
}

async function runAudienceWebsite(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const { website } = client.audiences;
  const subcommand = parsed.positional[2];
  if (subcommand === "domain") {
    const action = parsed.positional[3];
    const id = requirePositional(parsed.positional, 4, "audience id");
    if (action === "set") {
      const hostname = requirePositional(parsed.positional, 5, "hostname");
      writeJson(out, await website.setDomain(id, { hostname }));
    } else if (action === "check") {
      writeJson(out, await website.checkDomain(id));
    } else if (action === "remove") {
      writeJson(out, await website.removeDomain(id));
    } else {
      throw new CliUsageError("Unknown audiences website domain command.");
    }
    return;
  }
  const id = requirePositional(parsed.positional, 3, "audience id");
  if (subcommand === "get") {
    writeJson(out, await website.get(id));
  } else if (subcommand === "update") {
    const changes = await websiteChanges(getRequiredString(parsed.options, "changes"));
    writeJson(out, await website.update(id, changes));
  } else if (subcommand === "preview") {
    const changesInput = getString(parsed.options, "changes");
    const views = previewViews(parsed.options);
    const preview = await website.preview(id, {
      ...(changesInput !== undefined ? { changes: await websiteChanges(changesInput) } : {}),
      ...(views !== undefined ? { views } : {}),
    });
    const images = await savePreviewImages(preview.images, `${id}-website`, parsed.options);
    writeJson(out, { ...preview, images });
  } else if (subcommand === "publish") {
    writeJson(out, await website.publish(id));
  } else if (subcommand === "unpublish") {
    writeJson(out, await website.unpublish(id));
  } else {
    throw new CliUsageError("Unknown audiences website command.");
  }
}

function authorFields(options: ParsedArgs["options"]): UpdateNewsletterAuthorParams {
  const name = getString(options, "name");
  const photo_url = getNullableString(options, "photo-url");
  const show_in_email = getBoolean(options, "show-in-email");
  const show_on_web = getBoolean(options, "show-on-web");
  const reply_to_mailbox_id = getNullableString(options, "reply-to-mailbox-id");
  return {
    ...(name !== undefined ? { name } : {}),
    ...(photo_url !== undefined ? { photo_url } : {}),
    ...(show_in_email !== undefined ? { show_in_email } : {}),
    ...(show_on_web !== undefined ? { show_on_web } : {}),
    ...(reply_to_mailbox_id !== undefined ? { reply_to_mailbox_id } : {}),
  };
}

async function runAudienceAuthors(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const { authors } = client.audiences;
  const subcommand = parsed.positional[2];
  const audienceId = requirePositional(parsed.positional, 3, "audience id");
  if (subcommand === "list") {
    writeJson(out, await authors.list(audienceId));
    return;
  }
  if (subcommand === "create") {
    const name = getRequiredString(parsed.options, "name");
    writeJson(out, await authors.create(audienceId, { ...authorFields(parsed.options), name }));
    return;
  }
  const authorId = requirePositional(parsed.positional, 4, "author id");
  if (subcommand === "update") {
    const params = authorFields(parsed.options);
    if (Object.keys(params).length === 0) {
      throw new CliUsageError("Provide at least one field to update.");
    }
    writeJson(out, await authors.update(audienceId, authorId, params));
    return;
  }
  if (subcommand === "delete") {
    await authors.delete(audienceId, authorId);
    writeJson(out, { ok: true, id: authorId });
    return;
  }
  throw new CliUsageError("Unknown audiences authors command.");
}

async function runAudienceDesign(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[2];
  const id = requirePositional(parsed.positional, 3, "audience id");
  if (subcommand === "get") {
    writeJson(out, await client.audiences.getDesign(id));
  } else if (subcommand === "update") {
    const design = await readNewsletterDesign(getRequiredString(parsed.options, "design"));
    writeJson(out, await client.audiences.updateDesign(id, design));
  } else if (subcommand === "preview") {
    const designInput = getString(parsed.options, "design");
    const layout = getEnum(parsed.options, "layout", DESIGN_PRESETS);
    const views = previewViews(parsed.options);
    const preview = await client.audiences.previewDesign(id, {
      ...(designInput !== undefined ? { design: await readNewsletterDesign(designInput) } : {}),
      ...(layout !== undefined ? { layout } : {}),
      ...(views !== undefined ? { views } : {}),
    });
    const images = await savePreviewImages(preview.images, `${id}-design`, parsed.options);
    writeJson(out, { ...preview, images });
  } else if (subcommand === "publish") {
    const design = await readNewsletterDesign(getRequiredString(parsed.options, "design"));
    writeJson(out, await client.audiences.publishDesign(id, design));
  } else {
    throw new CliUsageError("Unknown audiences design command.");
  }
}

async function runAudiences(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "subscribers") {
    await runSubscribers(client, parsed, out);
    return;
  }
  if (subcommand === "design") {
    await runAudienceDesign(client, parsed, out);
    return;
  }
  if (subcommand === "website") {
    await runAudienceWebsite(client, parsed, out);
    return;
  }
  if (subcommand === "authors") {
    await runAudienceAuthors(client, parsed, out);
    return;
  }
  if (subcommand === "feed") {
    await runAudienceFeed(client, parsed, out);
    return;
  }
  if (subcommand === "welcome") {
    await runAudienceWelcome(client, parsed, out);
    return;
  }
  if (subcommand === "segments") {
    await runAudienceSegments(client, parsed, out);
    return;
  }
  if (subcommand === "list") {
    writeJson(
      out,
      await client.audiences.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const description = getString(parsed.options, "description");
    writeJson(
      out,
      await client.audiences.create({
        name: requirePositional(parsed.positional, 2, "audience name"),
        consent_source: getRequiredString(parsed.options, "consent-source"),
        ...(description ? { description } : {}),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.audiences.get(requirePositional(parsed.positional, 2, "audience id")),
    );
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "audience id");
    const name = getString(parsed.options, "name");
    const description = getString(parsed.options, "description");
    const view_in_browser_default = getBoolean(parsed.options, "view-in-browser-default");
    const track_engagement_default = getBoolean(parsed.options, "track-engagement-default");
    const publish_target_default = parsePublishTarget(parsed.options, "publish-target-default");
    const add_utm_tags_default = getBoolean(parsed.options, "add-utm-tags-default");
    const feedEntryUrlDefault = getString(parsed.options, "feed-entry-url-default");
    const cleanup_enabled = getBoolean(parsed.options, "cleanup");
    const cleanup_send_last_chance = getBoolean(parsed.options, "cleanup-send-last-chance");
    const cleanup_ignored_issues = getNumber(parsed.options, "cleanup-ignored-issues");
    const cleanup_inactive_days = getNumber(parsed.options, "cleanup-inactive-days");
    const confirmation_email_copy = await emailCopyOption(
      parsed.options,
      "confirmation-email-copy",
    );
    const last_chance_email_copy = await emailCopyOption(parsed.options, "last-chance-email-copy");
    writeJson(
      out,
      await client.audiences.update(id, {
        ...(name ? { name } : {}),
        ...(description ? { description } : {}),
        ...(view_in_browser_default !== undefined ? { view_in_browser_default } : {}),
        ...(track_engagement_default !== undefined ? { track_engagement_default } : {}),
        ...(publish_target_default !== undefined ? { publish_target_default } : {}),
        ...(add_utm_tags_default !== undefined ? { add_utm_tags_default } : {}),
        ...(feedEntryUrlDefault !== undefined
          ? { feed_entry_url_default: feedEntryUrlDefault === "null" ? null : feedEntryUrlDefault }
          : {}),
        ...(cleanup_enabled !== undefined ? { cleanup_enabled } : {}),
        ...(cleanup_ignored_issues !== undefined ? { cleanup_ignored_issues } : {}),
        ...(cleanup_inactive_days !== undefined ? { cleanup_inactive_days } : {}),
        ...(cleanup_send_last_chance !== undefined ? { cleanup_send_last_chance } : {}),
        ...(confirmation_email_copy !== undefined ? { confirmation_email_copy } : {}),
        ...(last_chance_email_copy !== undefined ? { last_chance_email_copy } : {}),
      }),
    );
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "audience id");
    await client.audiences.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown audiences command.");
}

async function runNewsletterFlows(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const [, command] = parsed.positional;
  const options = parsed.options;
  const flows = client.newsletterFlows;
  const idempotencyKey = getString(options, "idempotency-key");
  const methodOptions = idempotencyKey ? { idempotencyKey } : undefined;

  if (command === "list") {
    writeJson(out, await flows.list({ audience_id: getString(options, "audience-id") }));
    return;
  }
  if (command === "create") {
    const template = z
      .enum(["empty", "welcome_series", "lead_magnet"])
      .optional()
      .safeParse(getString(options, "template"));
    if (!template.success)
      throw new CliUsageError("--template must be empty, welcome_series or lead_magnet.");
    writeJson(
      out,
      await flows.create(
        {
          audience_id: getRequiredString(options, "audience-id"),
          name: getRequiredString(options, "name"),
          template: template.data,
        },
        methodOptions,
      ),
    );
    return;
  }

  const id = requirePositional(parsed.positional, 2, "flow id");
  switch (command) {
    case "get":
      writeJson(out, await flows.get(id));
      return;
    case "update": {
      const status = z.enum(["on", "off"]).optional().safeParse(getString(options, "status"));
      if (!status.success) throw new CliUsageError("--status must be on or off.");
      writeJson(
        out,
        await flows.update(
          id,
          {
            name: getString(options, "name"),
            status: status.data,
          },
          methodOptions,
        ),
      );
      return;
    }
    case "delete":
      await flows.delete(id);
      writeJson(out, { ok: true, id });
      return;
    case "save-draft": {
      const revision = newsletterFlowRevision(options);
      const graph = await readJsonInput(getRequiredString(options, "graph"));
      if (!isJsonObject(graph)) throw new CliUsageError("--graph must be a JSON object or @file.");
      writeJson(
        out,
        await client.request<NewsletterFlowVersion>({
          method: "PUT",
          path: `/newsletter-flows/${encodeURIComponent(id)}/draft`,
          body: { revision, graph },
          methodOptions,
        }),
      );
      return;
    }
    case "publish": {
      const revision = newsletterFlowRevision(options);
      const timestamps = z
        .record(z.string(), z.iso.datetime())
        .optional()
        .safeParse(await readJsonInput(getString(options, "email-updated-at")));
      if (!timestamps.success) {
        throw new CliUsageError(
          "--email-updated-at must be a JSON object of newsletter IDs and UTC timestamps.",
        );
      }
      writeJson(
        out,
        await flows.publish(
          id,
          {
            revision,
            email_updated_at: timestamps.data,
            move_runs: getBoolean(options, "move-runs"),
          },
          methodOptions,
        ),
      );
      return;
    }
    case "resume":
      writeJson(out, await flows.resume(id, methodOptions));
      return;
    case "create-email":
      writeJson(
        out,
        await flows.createEmail(id, await newsletterFlowEmailParams(options), methodOptions),
      );
      return;
    case "update-email": {
      const newsletterId = requirePositional(parsed.positional, 3, "newsletter id");
      writeJson(
        out,
        await flows.updateEmail(
          id,
          newsletterId,
          await newsletterFlowEmailParams(options),
          methodOptions,
        ),
      );
      return;
    }
    case "stats":
      writeJson(out, await flows.stats(id, { version_id: getString(options, "version-id") }));
      return;
    case "list-runs": {
      const state = z
        .enum(["waiting", "sending", "finished", "stopped"])
        .optional()
        .safeParse(getString(options, "state"));
      if (!state.success)
        throw new CliUsageError("--state must be waiting, sending, finished or stopped.");
      const limit = getNumber(options, "limit");
      if (limit !== undefined && (limit < 1 || limit > 100)) {
        throw new CliUsageError("--limit must be from 1 to 100.");
      }
      writeJson(
        out,
        await flows.listRuns(id, {
          state: state.data,
          subscriber_id: getString(options, "subscriber-id"),
          limit,
        }),
      );
      return;
    }
    case "start-runs": {
      const values = optionValue(options, "subscriber-id");
      const subscriberIds = isStringArray(values)
        ? values
        : typeof values === "string"
          ? [values]
          : [];
      if (subscriberIds.length < 1 || subscriberIds.length > 100) {
        throw new CliUsageError("Provide --subscriber-id 1 to 100 times.");
      }
      writeJson(out, await flows.startRuns(id, { subscriber_ids: subscriberIds }, methodOptions));
      return;
    }
    case "stop-run": {
      const runId = requirePositional(parsed.positional, 3, "run id");
      await flows.stopRun(id, runId);
      writeJson(out, { ok: true, id: runId });
      return;
    }
    default:
      throw new CliUsageError("Unknown newsletter-flows command.");
  }
}

function newsletterFlowRevision(options: ParsedArgs["options"]): number {
  const revision = getNumber(options, "revision");
  if (revision === undefined || revision < 1) {
    throw new CliUsageError("--revision must be a positive integer.");
  }
  return revision;
}

async function newsletterFlowEmailParams(
  options: ParsedArgs["options"],
): Promise<SaveNewsletterFlowEmailParams> {
  const params = await newsletterEmailParams(options);
  if (params.blocks !== undefined && params.content_markdown !== undefined) {
    throw new CliUsageError("Provide only one of --blocks or --markdown.");
  }
  if (getBoolean(options, "clear-preview-text")) return { ...params, preview_text: null };
  return params;
}

async function runNewsletterDomains(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "get") {
    const id = requirePositional(parsed.positional, 2, "newsletter domain id");
    writeJson(out, await client.newsletters.domains.get(id));
    return;
  }
  if (subcommand === "list") {
    writeJson(
      out,
      await client.newsletters.domains.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const mainDomain = getBoolean(parsed.options, "main-domain") === true;
    const subdomain = getString(parsed.options, "subdomain");
    if (mainDomain && subdomain !== undefined) {
      throw new CliUsageError("Use either --subdomain or --main-domain, not both.");
    }
    writeJson(
      out,
      await client.newsletters.domains.create({
        root_domain: getRequiredString(parsed.options, "root-domain"),
        reply_to_address: getRequiredString(parsed.options, "reply-to-address"),
        subdomain: mainDomain ? null : subdomain,
        from_local_part: getString(parsed.options, "from-local-part"),
        reply_to_name: getString(parsed.options, "reply-to-name"),
      }),
    );
    return;
  }
  if (subcommand === "verify") {
    const id = requirePositional(parsed.positional, 2, "newsletter domain id");
    writeJson(out, await client.newsletters.domains.verify(id));
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "newsletter domain id");
    await client.newsletters.domains.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown newsletter-domains command.");
}

async function runNewsletterSenderIdentities(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "get") {
    const id = requirePositional(parsed.positional, 2, "sender identity id");
    writeJson(out, await client.newsletters.senderIdentities.get(id));
    return;
  }
  if (subcommand === "list") {
    writeJson(
      out,
      await client.newsletters.senderIdentities.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.newsletters.senderIdentities.create({
        newsletter_domain_id: getRequiredString(parsed.options, "newsletter-domain-id"),
        from_name: getRequiredString(parsed.options, "from-name"),
        business_name: getRequiredString(parsed.options, "business-name"),
        postal_address: getString(parsed.options, "postal-address"),
        footer_text: getString(parsed.options, "footer-text"),
        make_default: getBoolean(parsed.options, "make-default"),
      }),
    );
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "sender identity id");
    writeJson(
      out,
      await client.newsletters.senderIdentities.update(id, {
        newsletter_domain_id: getString(parsed.options, "newsletter-domain-id"),
        from_name: getString(parsed.options, "from-name"),
        business_name: getString(parsed.options, "business-name"),
        postal_address: getString(parsed.options, "postal-address"),
        footer_text: getString(parsed.options, "footer-text"),
        make_default: getBoolean(parsed.options, "make-default"),
      }),
    );
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "sender identity id");
    await client.newsletters.senderIdentities.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown newsletter-sender-identities command.");
}

const STARTING_POINT_KINDS = [
  "designs",
  "layouts",
  "templates",
  "sections",
] as const satisfies readonly NewsletterStartingPointKind[];

async function runNewsletters(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "create") {
    writeJson(out, await client.newsletters.create(await newsletterCreateParams(parsed.options)));
    return;
  }
  if (subcommand === "duplicate") {
    const id = requirePositional(parsed.positional, 2, "newsletter id");
    writeJson(out, await client.newsletters.duplicate(id));
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "newsletter id");
    writeJson(
      out,
      await client.newsletters.update(id, await newsletterUpdateParams(parsed.options)),
    );
    return;
  }
  if (subcommand === "preview") {
    const subscriberId = getString(parsed.options, "subscriber-id");
    const designInput = getString(parsed.options, "design");
    const design = designInput === undefined ? undefined : await readNewsletterDesign(designInput);
    const params: PreviewNewsletterParams = {
      ...(subscriberId !== undefined
        ? { preview_as: { type: "subscriber", subscriber_id: subscriberId } }
        : {}),
      ...(design !== undefined ? { design } : {}),
    };
    writeJson(
      out,
      await client.newsletters.preview(
        requirePositional(parsed.positional, 2, "newsletter id"),
        subscriberId !== undefined || design !== undefined ? params : undefined,
      ),
    );
    return;
  }
  if (subcommand === "preview-images") {
    const id = requirePositional(parsed.positional, 2, "newsletter id");
    const designInput = getString(parsed.options, "design");
    const views = previewViews(parsed.options);
    const preview = await client.newsletters.previewImages(id, {
      ...(designInput !== undefined ? { design: await readNewsletterDesign(designInput) } : {}),
      ...(views !== undefined ? { views } : {}),
    });
    writeJson(out, {
      ...preview,
      images: await savePreviewImages(preview.images, id, parsed.options),
    });
    return;
  }
  if (subcommand === "starting-points") {
    const kind = enumValue(
      "kind",
      requirePositional(parsed.positional, 2, "kind: designs, layouts, templates or sections"),
      STARTING_POINT_KINDS,
    );
    writeJson(
      out,
      await client.newsletters.listStartingPoints({
        kind,
        id: parsed.positional[3],
        audience_id: getString(parsed.options, "audience-id"),
        cover: getEnum(parsed.options, "cover", ["agentic", "saas", "playful", "developer"]),
        language: getEnum(parsed.options, "language", ["en", "fr", "es"]),
      }),
    );
    return;
  }
  if (subcommand === "recipients") {
    await runNewsletterRecipients(client, parsed, out);
    return;
  }
  if (subcommand === "preflight") {
    writeJson(
      out,
      await client.newsletters.preflight(requirePositional(parsed.positional, 2, "newsletter id")),
    );
    return;
  }
  if (subcommand === "test-send") {
    writeJson(
      out,
      await client.newsletters.sendTest(requirePositional(parsed.positional, 2, "newsletter id"), {
        recipient_email: getRequiredString(parsed.options, "recipient-email"),
      }),
    );
    return;
  }
  if (subcommand === "schedule") {
    const limit = getNumber(parsed.options, "limit");
    writeJson(
      out,
      await client.newsletters.schedule(requirePositional(parsed.positional, 2, "newsletter id"), {
        scheduled_at: getRequiredString(parsed.options, "scheduled-at"),
        ...(limit !== undefined ? { limit } : {}),
      }),
    );
    return;
  }
  if (subcommand === "send-more") {
    const count = getNumber(parsed.options, "count");
    writeJson(
      out,
      await client.newsletters.sendToMore(
        requirePositional(parsed.positional, 2, "newsletter id"),
        count !== undefined ? { count } : {},
      ),
    );
    return;
  }
  if (subcommand === "cancel") {
    writeJson(
      out,
      await client.newsletters.cancel(requirePositional(parsed.positional, 2, "newsletter id")),
    );
    return;
  }
  if (subcommand === "resume") {
    writeJson(
      out,
      await client.newsletters.resume(requirePositional(parsed.positional, 2, "newsletter id")),
    );
    return;
  }
  throw new CliUsageError("Unknown newsletters command.");
}

async function runNewsletterRecipients(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const action = parsed.positional[2];
  const newsletterId = requirePositional(parsed.positional, 3, "newsletter id");
  if (action === "list") {
    writeJson(
      out,
      await client.newsletters.recipients.list(newsletterId, {
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
        status: getEnum(parsed.options, "status", NEWSLETTER_RECIPIENT_STATUSES),
        reason: getEnum(parsed.options, "reason", NEWSLETTER_RECIPIENT_REASONS),
      }),
    );
    return;
  }
  if (action === "by-email") {
    writeJson(
      out,
      await client.newsletters.recipients.getByEmail(
        newsletterId,
        requirePositional(parsed.positional, 4, "email"),
      ),
    );
    return;
  }
  throw new CliUsageError("Unknown newsletters recipients command.");
}

async function runNewsletterAssets(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
  fetchImpl: typeof fetch,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") {
    const kind = getString(parsed.options, "kind");
    if (kind !== undefined && kind !== "image" && kind !== "video") {
      throw new CliUsageError("--kind must be image or video.");
    }
    writeJson(
      out,
      await client.newsletters.assets.list({
        cursor: getString(parsed.options, "cursor"),
        limit: getNumber(parsed.options, "limit"),
        kind,
        q: getString(parsed.options, "q"),
      }),
    );
    return;
  }
  if (subcommand === "upload") {
    const filePath = requirePositional(parsed.positional, 2, "file");
    const data = await readFile(realpathSync(filePath));
    const filename =
      getString(parsed.options, "filename") ?? filePath.split(/[\\/]/).at(-1) ?? "newsletter-asset";
    const contentType = newsletterAssetContentType(
      filePath,
      getString(parsed.options, "content-type"),
    );
    const thumbnail = contentType.startsWith("video/")
      ? await readNewsletterVideoThumbnail(parsed.options)
      : undefined;
    const prepared = await client.newsletters.assets.prepareUpload({
      filename,
      content_type: contentType,
      size: data.byteLength,
      sha256: createHash("sha256").update(data).digest("hex"),
    });

    await putPreparedNewsletterBytes(fetchImpl, prepared.upload_url, prepared.upload_headers, data);
    if (prepared.kind === "video") {
      if (!thumbnail) throw new CliUsageError("Video uploads require --thumbnail <jpeg-file>.");
      await putPreparedNewsletterBytes(
        fetchImpl,
        prepared.thumbnail_upload_url,
        prepared.thumbnail_upload_headers,
        thumbnail,
      );
    }

    const completion = await fetchImpl(prepared.complete_url, {
      method: prepared.complete_method,
      redirect: "error",
    });
    if (!completion.ok) {
      throw new CliHttpError(completion.status, { response: await completion.text() });
    }
    const asset: unknown = await completion.json();
    writeJson(out, asset);
    return;
  }
  if (subcommand === "register-url") {
    writeJson(
      out,
      await client.newsletters.assets.registerFromUrl({
        url: requirePositional(parsed.positional, 2, "url"),
        filename: getString(parsed.options, "filename"),
        thumbnail_url: getString(parsed.options, "thumbnail-url"),
      }),
    );
    return;
  }
  throw new CliUsageError("Unknown newsletter-assets command.");
}

function newsletterAssetContentType(
  filePath: string,
  declared: string | undefined,
): NewsletterAssetContentType {
  const value = declared?.trim().toLowerCase() ?? "";
  switch (value) {
    case "image/gif":
    case "image/jpeg":
    case "image/png":
    case "image/webp":
    case "video/mp4":
    case "video/quicktime":
    case "video/webm":
      return value;
    default:
      if (value) throw new CliUsageError("Unsupported newsletter asset content type.");
  }

  const lowerPath = filePath.toLowerCase();
  if (lowerPath.endsWith(".gif")) return "image/gif";
  if (lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg")) return "image/jpeg";
  if (lowerPath.endsWith(".png")) return "image/png";
  if (lowerPath.endsWith(".webp")) return "image/webp";
  if (lowerPath.endsWith(".mp4")) return "video/mp4";
  if (lowerPath.endsWith(".mov")) return "video/quicktime";
  if (lowerPath.endsWith(".webm")) return "video/webm";
  throw new CliUsageError("Use --content-type for this newsletter asset file.");
}

async function readNewsletterVideoThumbnail(options: ParsedArgs["options"]): Promise<Uint8Array> {
  const thumbnailPath = getString(options, "thumbnail");
  if (!thumbnailPath) throw new CliUsageError("Video uploads require --thumbnail <jpeg-file>.");
  const bytes = await readFile(realpathSync(thumbnailPath));
  if (bytes.byteLength < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new CliUsageError("--thumbnail must be a JPEG file.");
  }
  return bytes;
}

function uploadBody(bytes: Uint8Array): ArrayBuffer {
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return body;
}

async function putPreparedNewsletterBytes(
  fetchImpl: typeof fetch,
  url: string,
  headers: NewsletterAssetUpload["upload_headers"],
  bytes: Uint8Array,
): Promise<void> {
  const response = await fetchImpl(url, {
    method: "PUT",
    headers,
    body: uploadBody(bytes),
    redirect: "error",
  });
  if (!response.ok) {
    throw new CliHttpError(response.status, { response: await response.text() });
  }
}

const CALENDAR_EVENT_STATUSES = [
  "confirmed",
  "tentative",
  "cancelled",
] as const satisfies readonly NonNullable<CreateCalendarEventParams["status"]>[];
const CALENDAR_FREE_BUSY_STATUSES = ["free", "busy"] as const satisfies readonly NonNullable<
  CreateCalendarEventParams["free_busy_status"]
>[];
const CALENDAR_PRIVACIES = ["public", "private", "secret"] as const satisfies readonly NonNullable<
  CreateCalendarEventParams["privacy"]
>[];
const UNSUBSCRIBE_SCOPES = [
  "organization",
  "audience",
] as const satisfies readonly UnsubscribeScope[];
const CALENDAR_INVITATION_LANGUAGES = ["en", "fr", "es"] as const satisfies readonly NonNullable<
  CreateCalendarEventParams["invitation_language"]
>[];

type CalendarEventCliFields = Pick<
  CreateCalendarEventParams,
  | "description"
  | "timezone"
  | "duration"
  | "all_day"
  | "location"
  | "video_url"
  | "color"
  | "status"
  | "free_busy_status"
  | "privacy"
  | "invitation_language"
  | "reminders"
  | "attendees"
>;

function requireNumber(options: ParsedArgs["options"], key: string): number {
  const value = getNumber(options, key);
  if (value === undefined) throw new CliUsageError(`Missing --${key}.`);
  return value;
}

function getIntList(options: ParsedArgs["options"], key: string): number[] {
  return getStringList(options, key).map((raw) => {
    const value = Number(raw);
    if (!Number.isInteger(value)) {
      throw new CliUsageError(`--${key} must be a comma-separated list of integers.`);
    }
    return value;
  });
}

function requireIntList(options: ParsedArgs["options"], key: string): number[] {
  const values = getIntList(options, key);
  if (values.length === 0) throw new CliUsageError(`Missing --${key}.`);
  return values;
}

function isWebhookEventType(value: string): value is WebhookEventType {
  return WEBHOOK_EVENT_TYPE_SET.has(value);
}

function enumValue<T extends string>(key: string, value: string, allowed: readonly T[]): T {
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new CliUsageError(`--${key} must be one of: ${allowed.join(", ")}.`);
  }
  return match;
}

function getEnum<T extends string>(
  options: ParsedArgs["options"],
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = getString(options, key);
  return value === undefined ? undefined : enumValue(key, value, allowed);
}

function getEnumList<T extends string>(
  options: ParsedArgs["options"],
  key: string,
  allowed: readonly T[],
): T[] | undefined {
  const values = getStringList(options, key);
  return values.length > 0 ? values.map((value) => enumValue(key, value, allowed)) : undefined;
}

function getConferencingProvider(
  options: ParsedArgs["options"],
): ConferencingProviderId | null | undefined {
  const value = getString(options, "conferencing-provider");
  if (value === undefined) return undefined;
  if (value === "none") return null;
  return getEnum(options, "conferencing-provider", CONFERENCING_PROVIDER_IDS);
}

function isBookingPageQuestionInput(value: unknown): value is BookingPageQuestionInput {
  if (!isJsonObject(value)) return false;
  const { id, label, type, required } = value;
  return (
    (id === undefined || typeof id === "string") &&
    typeof label === "string" &&
    BOOKING_PAGE_QUESTION_TYPES.some((candidate) => candidate === type) &&
    (required === undefined || typeof required === "boolean")
  );
}

async function readBookingPageQuestions(
  options: ParsedArgs["options"],
): Promise<readonly BookingPageQuestionInput[] | undefined> {
  const parsed = await readJsonInput(getString(options, "questions"));
  if (parsed === undefined) return undefined;
  if (!Array.isArray(parsed) || !parsed.every(isBookingPageQuestionInput)) {
    throw new CliUsageError(
      `--questions must be a JSON array of { id?, label, type, required? } objects whose type is one of: ${BOOKING_PAGE_QUESTION_TYPES.join(", ")}.`,
    );
  }
  return parsed;
}

function isReminderArray(value: unknown): value is readonly Reminder[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        !Array.isArray(item) &&
        "minutes_before" in item &&
        Number.isInteger(item.minutes_before),
    )
  );
}

async function readRemindersInput(
  value: string | undefined,
): Promise<readonly Reminder[] | undefined> {
  const parsed = await readJsonInput(value);
  if (parsed === undefined) return undefined;
  if (!isReminderArray(parsed)) {
    throw new CliUsageError("--reminders must be a JSON array of { minutes_before } objects.");
  }
  return parsed;
}

function isAttendeeArray(value: unknown): value is readonly { email: string; name?: string }[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) return false;
      const email = Reflect.get(item, "email");
      const name = Reflect.get(item, "name");
      return typeof email === "string" && (name === undefined || typeof name === "string");
    })
  );
}

async function readAttendeesInput(
  value: string | undefined,
): Promise<readonly { email: string; name?: string }[] | undefined> {
  const parsed = await readJsonInput(value);
  if (parsed === undefined) return undefined;
  if (!isAttendeeArray(parsed)) {
    throw new CliUsageError("--attendees must be a JSON array of { email, name? } objects.");
  }
  return parsed;
}

async function calendarEventFields(
  options: ParsedArgs["options"],
): Promise<Partial<CalendarEventCliFields>> {
  const description = getString(options, "description");
  const timezone = getString(options, "timezone");
  const duration = getString(options, "duration");
  const allDay = getBoolean(options, "all-day");
  const location = getString(options, "location");
  const videoUrl = getString(options, "video-url");
  const color = getString(options, "color");
  const status = getEnum(options, "status", CALENDAR_EVENT_STATUSES);
  const freeBusyStatus = getEnum(options, "free-busy-status", CALENDAR_FREE_BUSY_STATUSES);
  const privacy = getEnum(options, "privacy", CALENDAR_PRIVACIES);
  const invitationLanguage = getEnum(options, "invitation-language", CALENDAR_INVITATION_LANGUAGES);
  const reminders = await readRemindersInput(getString(options, "reminders"));
  const attendees = await readAttendeesInput(getString(options, "attendees"));

  return {
    ...(description !== undefined ? { description } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(duration !== undefined ? { duration } : {}),
    ...(allDay !== undefined ? { all_day: allDay } : {}),
    ...(location !== undefined ? { location } : {}),
    ...(videoUrl !== undefined ? { video_url: videoUrl } : {}),
    ...(color !== undefined ? { color } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(freeBusyStatus !== undefined ? { free_busy_status: freeBusyStatus } : {}),
    ...(privacy !== undefined ? { privacy } : {}),
    ...(invitationLanguage !== undefined ? { invitation_language: invitationLanguage } : {}),
    ...(reminders !== undefined ? { reminders } : {}),
    ...(attendees !== undefined ? { attendees } : {}),
  };
}

async function runCalendarEvents(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[2];
  const options = parsed.options;
  if (subcommand === "list") {
    const params: ListCalendarEventsParams = {
      mailbox: getRequiredString(options, "mailbox"),
      from: getRequiredString(options, "from"),
      to: getRequiredString(options, "to"),
      expand: getBoolean(options, "expand"),
      calendar_id: getString(options, "calendar-id"),
      q: getString(options, "search"),
      cursor: getString(options, "cursor"),
      limit: getNumber(options, "limit"),
    };
    writeJson(out, await client.calendar.events.list(params));
    return;
  }
  if (subcommand === "create") {
    const params: CreateCalendarEventParams = {
      mailbox: getRequiredString(options, "mailbox"),
      title: getRequiredString(options, "title"),
      start: getRequiredString(options, "start"),
      calendar_id: getString(options, "calendar-id"),
      operation_key: getString(options, "operation-key"),
      conferencing_provider: getEnum(options, "conferencing-provider", ["google_meet"] as const),
      send_invitations: getBoolean(options, "send-invitations"),
      ...(await calendarEventFields(options)),
    };
    writeJson(out, await client.calendar.events.create(params));
    return;
  }
  if (subcommand === "get") {
    const id = requirePositional(parsed.positional, 3, "event id");
    writeJson(
      out,
      await client.calendar.events.get(id, { mailbox: getRequiredString(options, "mailbox") }),
    );
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 3, "event id");
    const params: UpdateCalendarEventParams = {
      mailbox: getRequiredString(options, "mailbox"),
      title: getString(options, "title"),
      start: getString(options, "start"),
      operation_key: getString(options, "operation-key"),
      expected_revision: getString(options, "expected-revision"),
      send_guest_updates: getBoolean(options, "send-guest-updates"),
      ...(await calendarEventFields(options)),
    };
    writeJson(out, await client.calendar.events.update(id, params));
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 3, "event id");
    await client.calendar.events.delete(id, { mailbox: getRequiredString(options, "mailbox") });
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown calendar events command.");
}

async function runCalendar(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "calendars") {
    if (parsed.positional[2] !== "list")
      throw new CliUsageError("Unknown calendar calendars command.");
    writeJson(
      out,
      await client.calendar.listCalendars({
        mailbox: getRequiredString(parsed.options, "mailbox"),
      }),
    );
    return;
  }
  if (subcommand === "events") {
    await runCalendarEvents(client, parsed, out);
    return;
  }
  if (subcommand === "availability") {
    const options = parsed.options;
    const days = getIntList(options, "days");
    const params: CalendarAvailabilityParams = {
      mailbox: getRequiredString(options, "mailbox"),
      from: getRequiredString(options, "from"),
      to: getRequiredString(options, "to"),
      duration: getNumber(options, "duration"),
      interval: getNumber(options, "interval"),
      timezone: getString(options, "timezone"),
      ...(days.length > 0 ? { days } : {}),
      window_start: getNumber(options, "window-start"),
      window_end: getNumber(options, "window-end"),
      buffer: getNumber(options, "buffer"),
      minimum_notice: getNumber(options, "minimum-notice"),
    };
    writeJson(out, await client.calendar.availability(params));
    return;
  }
  throw new CliUsageError("Unknown calendar command.");
}

function parseBookingLinkRanges(
  options: ParsedArgs["options"],
): readonly BookingLinkRange[] | null | undefined {
  const values = getStringList(options, "range");
  if (values.length === 0) return undefined;
  if (values.length === 1 && values[0] === "none") return null;
  return values.map((value) => {
    const [start, end, extra] = value.split("/");
    if (!start || !end || extra !== undefined) {
      throw new CliUsageError("--range must be <start>/<end>, two ISO 8601 instants.");
    }
    return { start, end };
  });
}

function getNullableNumber(options: ParsedArgs["options"], key: string): number | null | undefined {
  if (getString(options, key) === "none") return null;
  return getNumber(options, key);
}

function getNullableNumberChoice<T extends number>(
  options: ParsedArgs["options"],
  key: string,
  allowed: readonly T[],
): T | null | undefined {
  const value = getNullableNumber(options, key);
  if (value === undefined || value === null) return value;
  const choice = allowed.find((candidate) => candidate === value);
  if (choice === undefined) {
    throw new CliUsageError(`--${key} must be one of: ${allowed.join(", ")}, none.`);
  }
  return choice;
}

function getDurationOptions(options: ParsedArgs["options"]): number[] | undefined {
  if (getString(options, "duration-options") === "none") return [];
  const values = getIntList(options, "duration-options");
  return values.length > 0 ? values : undefined;
}

async function getFollowUpMessage(
  options: ParsedArgs["options"],
): Promise<string | null | undefined> {
  const value = getString(options, "follow-up-message");
  if (value === "none") return null;
  return readTextInput(value);
}

function isTimeInterval(value: unknown): value is BookingPageTimeInterval {
  return (
    isJsonObject(value) &&
    Number.isInteger(value.start_minutes) &&
    Number.isInteger(value.end_minutes)
  );
}

function isWeeklyInterval(value: unknown): value is BookingPageWeeklyInterval {
  return isJsonObject(value) && Number.isInteger(value.day) && isTimeInterval(value);
}

function isDateOverride(value: unknown): value is BookingPageDateOverride {
  return (
    isJsonObject(value) &&
    typeof value.start_date === "string" &&
    typeof value.end_date === "string" &&
    Array.isArray(value.intervals) &&
    value.intervals.every(isTimeInterval)
  );
}

async function readWeeklyHours(
  options: ParsedArgs["options"],
): Promise<readonly BookingPageWeeklyInterval[] | null | undefined> {
  const parsed = await readJsonInput(getString(options, "weekly-hours"));
  if (parsed === undefined || parsed === null) return parsed;
  if (!Array.isArray(parsed) || !parsed.every(isWeeklyInterval)) {
    throw new CliUsageError(
      "--weekly-hours must be a JSON array of { day, start_minutes, end_minutes } objects.",
    );
  }
  return parsed;
}

async function readDateOverrides(
  options: ParsedArgs["options"],
): Promise<readonly BookingPageDateOverride[] | undefined> {
  const parsed = await readJsonInput(getString(options, "date-overrides"));
  if (parsed === undefined) return undefined;
  if (!Array.isArray(parsed) || !parsed.every(isDateOverride)) {
    throw new CliUsageError(
      "--date-overrides must be a JSON array of { start_date, end_date, intervals: [{ start_minutes, end_minutes }] } objects.",
    );
  }
  return parsed;
}

function getReminderOffsets(
  options: ParsedArgs["options"],
): readonly number[] | (typeof BOOKING_PAGE_REMINDER_MINUTES)[number] | null | undefined {
  const key = "reminder-minutes-before";
  const value = getString(options, key);
  if (value === undefined || value === "none")
    return getNullableNumberChoice(options, key, BOOKING_PAGE_REMINDER_MINUTES);
  const offsets = requireIntList(options, key);
  if (
    offsets.length > 3 ||
    new Set(offsets).size !== offsets.length ||
    offsets.some((offset) => offset < 5 || offset > 10_080)
  ) {
    throw new CliUsageError(
      "--reminder-minutes-before takes up to three distinct integers from 5 to 10080, or none.",
    );
  }
  const preset = BOOKING_PAGE_REMINDER_MINUTES.find((minutes) => minutes === offsets[0]);
  return offsets.length === 1 && preset !== undefined ? preset : offsets;
}

async function readBookingPageScheduling(options: ParsedArgs["options"]) {
  return {
    duration_options: getDurationOptions(options),
    weekly_hours: await readWeeklyHours(options),
    date_overrides: await readDateOverrides(options),
    max_bookings_per_day: getNullableNumber(options, "max-bookings-per-day"),
    max_bookings_per_week: getNullableNumber(options, "max-bookings-per-week"),
    reminder_minutes_before: getReminderOffsets(options),
    follow_up_minutes_after: getNullableNumberChoice(
      options,
      "follow-up-minutes-after",
      BOOKING_PAGE_FOLLOW_UP_MINUTES,
    ),
    follow_up_message: await getFollowUpMessage(options),
  };
}

function getMaxBookings(options: ParsedArgs["options"]): number | null | undefined {
  if (getString(options, "max-bookings") === "unlimited") return null;
  return getNumber(options, "max-bookings");
}

function getNullableString(options: ParsedArgs["options"], key: string): string | null | undefined {
  const value = getString(options, key);
  return value === "none" ? null : value;
}

async function runBookingLinks(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  const options = parsed.options;
  if (subcommand === "list") {
    writeJson(
      out,
      await client.bookingLinks.list({
        cursor: getString(options, "cursor"),
        limit: getNumber(options, "limit"),
        status: getEnum(options, "status", BOOKING_LINK_STATUSES),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const ranges = parseBookingLinkRanges(options);
    if (ranges === null) throw new CliUsageError("--range none only applies to update.");
    const details = z
      .object({
        prefill: z
          .strictObject({
            name: z.string().optional(),
            email: z.string().optional(),
            answers: z.record(z.string(), z.string()).optional(),
          })
          .optional(),
        metadata: z.record(z.string(), z.string()).optional(),
      })
      .safeParse({
        prefill: await readJsonInput(getString(options, "prefill")),
        metadata: await readJsonInput(getString(options, "metadata")),
      });
    if (!details.success)
      throw new CliUsageError("Invalid booking link --prefill or --metadata JSON.");
    const params: CreateBookingLinkParams = {
      ...details.data,
      name: getRequiredString(options, "name"),
      mailbox: getRequiredString(options, "mailbox"),
      duration_minutes: requireNumber(options, "duration-minutes"),
      timezone: getRequiredString(options, "timezone"),
      offered_ranges: ranges,
      source_page_id: getString(options, "source-page"),
      description: getString(options, "description"),
      buffer_minutes: getNumber(options, "buffer-minutes"),
      minimum_notice_minutes: getNumber(options, "minimum-notice-minutes"),
      conferencing_provider: getConferencingProvider(options),
      max_bookings: getMaxBookings(options),
      expires_at: getString(options, "expires-at"),
    };
    writeJson(out, await client.bookingLinks.create(params));
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.bookingLinks.get(requirePositional(parsed.positional, 2, "booking link id")),
    );
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "booking link id");
    const params: UpdateBookingLinkParams = {
      name: getString(options, "name"),
      mailbox: getString(options, "mailbox"),
      duration_minutes: getNumber(options, "duration-minutes"),
      timezone: getString(options, "timezone"),
      offered_ranges: parseBookingLinkRanges(options),
      source_page_id: getNullableString(options, "source-page"),
      description: getString(options, "description"),
      buffer_minutes: getNumber(options, "buffer-minutes"),
      minimum_notice_minutes: getNumber(options, "minimum-notice-minutes"),
      conferencing_provider: getConferencingProvider(options),
      max_bookings: getMaxBookings(options),
      expires_at: getNullableString(options, "expires-at"),
    };
    writeJson(out, await client.bookingLinks.update(id, params));
    return;
  }
  if (subcommand === "revoke") {
    const id = requirePositional(parsed.positional, 2, "booking link id");
    writeJson(out, await client.bookingLinks.revoke(id));
    return;
  }
  throw new CliUsageError("Unknown booking-links command.");
}

function filesParent(options: ParsedArgs["options"]): string | null | undefined {
  const parent = getString(options, "parent");
  return parent === "root" ? null : parent;
}

async function readFilesUpload(path: string): Promise<Uint8Array> {
  const file = await open(realpathSync(path), "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new CliUsageError("Choose a regular file to upload.");
    const { size } = stat;
    if (size > 2 * 1024 ** 3) throw new CliUsageError("Drive files cannot exceed 2 GB.");
    const data = new Uint8Array(size);
    let offset = 0;
    while (offset < size) {
      const length = Math.min(size - offset, 8 * 1024 ** 2);
      const { bytesRead } = await file.read(data.subarray(offset, offset + length));
      if (!bytesRead) throw new CliUsageError("The file changed while it was being read.");
      offset += bytesRead;
    }
    if ((await file.stat()).size !== size) {
      throw new CliUsageError("The file changed while it was being read.");
    }
    return data;
  } finally {
    await file.close();
  }
}

async function saveFilesDownload(path: string, bytes: Uint8Array, replace: boolean): Promise<void> {
  if (replace) {
    const existing = await lstat(path).catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
      throw error;
    });
    if (existing && !existing.isFile()) {
      throw new CliUsageError(
        "Choose a regular file for --output. Shipmail cannot replace a directory, device or symbolic link.",
      );
    }
  }
  const directory = await mkdtemp(join(dirname(path), ".shipmail-"));
  const temporary = join(directory, "download");
  try {
    await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
    if (replace) await rename(temporary, path);
    else {
      try {
        await link(temporary, path);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "EEXIST") throw error;
        await copyFile(temporary, path, constants.COPYFILE_EXCL);
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function runFiles(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  const subcommand = parsed.positional[1];
  const options = parsed.options;
  if (subcommand === "ls" || subcommand === "list") {
    writeJson(
      out,
      await client.files.list({
        folder_id: getString(options, "folder"),
        limit: getNumber(options, "limit"),
        cursor: getString(options, "cursor"),
      }),
    );
    return;
  }
  if (subcommand === "get") {
    writeJson(out, await client.files.get(requirePositional(parsed.positional, 2, "file id")));
    return;
  }
  if (subcommand === "mkdir") {
    const name = requirePositional(parsed.positional, 2, "folder name");
    writeJson(out, await client.files.createFolder({ name, parent_id: filesParent(options) }));
    return;
  }
  if (subcommand === "mv") {
    const id = requirePositional(parsed.positional, 2, "file id");
    const name = getString(options, "name");
    const parent = filesParent(options);
    if (name === undefined && parent === undefined) {
      throw new CliUsageError("Pass --name, --parent, or both.");
    }
    writeJson(
      out,
      await client.files.update(id, {
        ...(name === undefined ? {} : { name }),
        ...(parent === undefined ? {} : { parent_id: parent }),
      }),
    );
    return;
  }
  if (subcommand === "rm") {
    writeJson(out, await client.files.trash(requirePositional(parsed.positional, 2, "file id")));
    return;
  }
  if (subcommand === "upload") {
    const filePath = requirePositional(parsed.positional, 2, "file");
    const data = await readFilesUpload(filePath);
    const name = getString(options, "name") ?? basename(filePath);
    writeJson(
      out,
      await client.files.upload({
        name,
        data,
        content_type: getString(options, "content-type") ?? contentTypeForFilename(name),
        parent_id: filesParent(options),
      }),
    );
    return;
  }
  if (subcommand === "download") {
    const id = requirePositional(parsed.positional, 2, "file id");
    const output = getString(options, "output");
    if (output !== undefined) {
      await saveFilesDownload(output, await client.files.download(id), true);
      out.write(`${output}\n`);
      return;
    }
    const outputPath = basename((await client.files.get(id)).name);
    const exists = (): CliUsageError =>
      new CliUsageError(
        `${outputPath} already exists. Pass --output <path> to save the file elsewhere.`,
      );
    if (existsSync(outputPath)) throw exists();
    const bytes = await client.files.download(id);
    await saveFilesDownload(outputPath, bytes, false).catch((error: unknown) => {
      throw error instanceof Error && "code" in error && error.code === "EEXIST" ? exists() : error;
    });
    out.write(`${outputPath}\n`);
    return;
  }
  throw new CliUsageError("Unknown files command.");
}

async function runBookingSettings(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "get") {
    writeJson(out, await client.bookingSettings.get());
    return;
  }
  if (subcommand === "update") {
    const sites = getStringList(parsed.options, "embed-site");
    const clearSites = getBoolean(parsed.options, "clear-embed-sites") === true;
    if (clearSites && sites.length > 0) {
      throw new CliUsageError("Use --embed-site or --clear-embed-sites.");
    }
    writeJson(
      out,
      await client.bookingSettings.update({
        accent: getString(parsed.options, "accent"),
        corners: getEnum(parsed.options, "corners", ["round", "soft", "square"] as const),
        show_badge: getBoolean(parsed.options, "show-badge"),
        ...(clearSites || sites.length ? { embed_allowed_sites: sites } : {}),
      }),
    );
    return;
  }
  throw new CliUsageError("Unknown booking-settings command.");
}

async function runBookings(client: ShipmailClient, parsed: ParsedArgs, out: Output): Promise<void> {
  if (parsed.positional[1] !== "list") throw new CliUsageError("Unknown bookings command.");
  const options = parsed.options;
  const status = getString(options, "status");
  writeJson(
    out,
    await client.bookings.list({
      booking_page_id: getString(options, "booking-page-id"),
      status:
        status === undefined
          ? undefined
          : enumValue<"confirmed" | "cancelled">("status", status, ["confirmed", "cancelled"]),
      from: getString(options, "from"),
      to: getString(options, "to"),
      cursor: getString(options, "cursor"),
      limit: getNumber(options, "limit"),
    }),
  );
}

function bookingAttendees(options: ParsedArgs["options"]): readonly string[] | undefined {
  const attendees = optionalIdList(options, "additional-attendees");
  return attendees?.length === 1 && attendees[0] === "none" ? [] : attendees;
}

function bookingPageOptions(options: ParsedArgs["options"]) {
  const end = getString(options, "last-bookable-date");
  const redirect = getString(options, "redirect-url");
  return {
    zoom_cloud_recording: getBoolean(options, "zoom-cloud-recording"),
    zoom_meeting_summary: getBoolean(options, "zoom-meeting-summary"),
    last_bookable_date: end === "none" ? null : end,
    redirect_url: redirect === "none" ? null : redirect,
  };
}

async function runBookingPages(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  const options = parsed.options;
  if (subcommand === "list") {
    writeJson(
      out,
      await client.bookingPages.list({
        cursor: getString(options, "cursor"),
        limit: getNumber(options, "limit"),
      }),
    );
    return;
  }
  if (subcommand === "create") {
    const scheduling = await readBookingPageScheduling(options);
    const hasWeeklyHours = Boolean(scheduling.weekly_hours);
    const days = getIntList(options, "availability-days");
    const params: CreateBookingPageParams = {
      name: getRequiredString(options, "name"),
      mailbox: getRequiredString(options, "mailbox"),
      slug: getRequiredString(options, "slug"),
      duration_minutes: requireNumber(options, "duration-minutes"),
      availability_days: hasWeeklyHours
        ? days.length > 0
          ? days
          : undefined
        : requireIntList(options, "availability-days"),
      window_start_minutes: hasWeeklyHours
        ? getNumber(options, "window-start-minutes")
        : requireNumber(options, "window-start-minutes"),
      window_end_minutes: hasWeeklyHours
        ? getNumber(options, "window-end-minutes")
        : requireNumber(options, "window-end-minutes"),
      timezone: getRequiredString(options, "timezone"),
      lock_timezone: getBoolean(options, "lock-timezone"),
      description: getString(options, "description"),
      buffer_minutes: getNumber(options, "buffer-minutes"),
      minimum_notice_minutes: getNumber(options, "minimum-notice-minutes"),
      max_advance_days: getNumber(options, "max-advance-days"),
      ...bookingPageOptions(options),
      conferencing_provider: getConferencingProvider(options),
      active: getBoolean(options, "active"),
      notify_host: getBoolean(options, "notify-host"),
      additional_attendees: bookingAttendees(options),
      require_email_verification: getBoolean(options, "require-email-verification"),
      questions: await readBookingPageQuestions(options),
      ...scheduling,
    };
    writeJson(out, await client.bookingPages.create(params));
    return;
  }
  if (subcommand === "get") {
    writeJson(
      out,
      await client.bookingPages.get(requirePositional(parsed.positional, 2, "booking page id")),
    );
    return;
  }
  if (subcommand === "duplicate") {
    const id = requirePositional(parsed.positional, 2, "booking page id");
    writeJson(
      out,
      await client.bookingPages.duplicate(id, {
        name: getString(options, "name"),
        slug: getString(options, "slug"),
        ...bookingPageOptions(options),
      }),
    );
    return;
  }
  if (subcommand === "slots") {
    const id = requirePositional(parsed.positional, 2, "booking page id");
    writeJson(
      out,
      await client.bookingPages.slots(id, {
        from: getString(options, "from"),
        to: getString(options, "to"),
        duration: getNumber(options, "duration"),
      }),
    );
    return;
  }
  if (subcommand === "update") {
    const id = requirePositional(parsed.positional, 2, "booking page id");
    const days = getIntList(options, "availability-days");
    const params: UpdateBookingPageParams = {
      name: getString(options, "name"),
      mailbox: getString(options, "mailbox"),
      slug: getString(options, "slug"),
      duration_minutes: getNumber(options, "duration-minutes"),
      ...(days.length > 0 ? { availability_days: days } : {}),
      window_start_minutes: getNumber(options, "window-start-minutes"),
      window_end_minutes: getNumber(options, "window-end-minutes"),
      timezone: getString(options, "timezone"),
      lock_timezone: getBoolean(options, "lock-timezone"),
      description: getString(options, "description"),
      buffer_minutes: getNumber(options, "buffer-minutes"),
      minimum_notice_minutes: getNumber(options, "minimum-notice-minutes"),
      max_advance_days: getNumber(options, "max-advance-days"),
      ...bookingPageOptions(options),
      conferencing_provider: getConferencingProvider(options),
      active: getBoolean(options, "active"),
      notify_host: getBoolean(options, "notify-host"),
      additional_attendees: bookingAttendees(options),
      require_email_verification: getBoolean(options, "require-email-verification"),
      questions: await readBookingPageQuestions(options),
      ...(await readBookingPageScheduling(options)),
    };
    writeJson(out, await client.bookingPages.update(id, params));
    return;
  }
  if (subcommand === "delete") {
    const id = requirePositional(parsed.positional, 2, "booking page id");
    await client.bookingPages.delete(id);
    writeJson(out, { ok: true, id });
    return;
  }
  throw new CliUsageError("Unknown booking-pages command.");
}

async function runAutomations(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  const idempotencyKey = getString(parsed.options, "idempotency-key");
  const options = idempotencyKey ? { idempotencyKey } : undefined;
  if (subcommand === "list") {
    writeJson(out, await client.automations.list());
    return;
  }
  if (subcommand === "create") {
    writeJson(
      out,
      await client.automations.create(
        {
          name: getRequiredString(parsed.options, "name"),
          definition: await automationDefinition(getRequiredString(parsed.options, "definition")),
        },
        options,
      ),
    );
    return;
  }
  const id = requirePositional(parsed.positional, 2, "automation id");
  if (subcommand === "get") {
    writeJson(out, await client.automations.get(id));
    return;
  }
  if (subcommand === "update") {
    const name = getString(parsed.options, "name");
    const definitionInput = getString(parsed.options, "definition");
    const status = automationStatus(parsed.options);
    const params: UpdateAutomationParams = {
      ...(name !== undefined ? { name } : {}),
      ...(definitionInput !== undefined
        ? { definition: await automationDefinition(definitionInput) }
        : {}),
      ...(status !== undefined ? { status } : {}),
    };
    if (Object.keys(params).length === 0) {
      throw new CliUsageError("Provide --name, --definition, or --status.");
    }
    writeJson(out, await client.automations.update(id, params, options));
    return;
  }
  if (subcommand === "run") {
    writeJson(out, await client.automations.run(id, options));
    return;
  }
  if (subcommand === "test") {
    writeJson(
      out,
      await client.automations.test(id, {
        mailbox_id: getRequiredString(parsed.options, "mailbox-id"),
        message_id: getRequiredString(parsed.options, "message-id"),
      }),
    );
    return;
  }
  throw new CliUsageError("Unknown automations command.");
}

function writeError(err: unknown, errOut: Output): void {
  if (err instanceof CliUsageError) {
    errOut.write(`Error: ${err.message}\n\n${usage()}`);
    return;
  }
  if (err instanceof CliHttpError) {
    errOut.write(`Error: HTTP ${err.status}\n${JSON.stringify(err.body, null, 2)}\n`);
    return;
  }
  if (err instanceof ShipmailError) {
    const shipmailError = err;
    const status = shipmailError.status !== undefined ? ` (HTTP ${shipmailError.status})` : "";
    const requestId = shipmailError.requestId ? ` request_id=${shipmailError.requestId}` : "";
    const messageId =
      shipmailError instanceof ReconciliationRequiredError && shipmailError.messageId
        ? ` message_id=${shipmailError.messageId}`
        : "";
    const message = shipmailError.outcomeUnknown
      ? "Shipmail could not confirm the outcome. Check the original operation before submitting it again."
      : shipmailError.status === 503
        ? "Shipmail is temporarily unavailable. Check https://status.shipmail.to."
        : shipmailError.message;
    const code = shipmailError.code ? ` code=${shipmailError.code}` : "";
    errOut.write(`Error: ${message}${status}${requestId}${messageId}${code}\n`);
    const retryAfter = shipmailError.retryAfter;
    if (
      shipmailError.retryable &&
      retryAfter !== undefined &&
      Number.isSafeInteger(Math.ceil(retryAfter)) &&
      retryAfter >= 0
    ) {
      errOut.write(
        `Retry after ${Math.ceil(retryAfter)} seconds. Reuse the original idempotency key for a supported write.\n`,
      );
    }
    if (
      shipmailError instanceof ValidationError ||
      shipmailError instanceof ConflictError ||
      shipmailError instanceof RateLimitError ||
      shipmailError instanceof QuotaExceededError
    ) {
      for (const detail of shipmailError.details ?? []) {
        const code = detail.code ? ` (${detail.code})` : "";
        errOut.write(`  ${detail.field}: ${detail.message}${code}\n`);
      }
    }
    if (shipmailError.actionUrl) {
      const reason = shipmailError.reason ? ` (${shipmailError.reason})` : "";
      errOut.write(`Ask the organization owner to open${reason}: ${shipmailError.actionUrl}\n`);
    }
    if (shipmailError.limit) {
      const { resource, used, limit, scope } = shipmailError.limit;
      errOut.write(`Limit: ${resource} ${used} of ${limit} (${scope})\n`);
    }
    return;
  }
  errOut.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
}

export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<number> {
  const parsed = parseCliArgs(argv);
  const out = options.stdout ?? stdout;
  const errOut = options.stderr ?? stderr;
  const command = parsed.positional[0];

  try {
    if (command === "version" || optionValue(parsed.options, "version")) {
      out.write(`${CLI_VERSION}\n`);
      return 0;
    }

    if ((command === "login" || command === "logout") && optionValue(parsed.options, "help")) {
      out.write(loginUsage());
      return 0;
    }

    if (!command || command === "help" || command === "-h" || optionValue(parsed.options, "help")) {
      out.write(usage());
      return 0;
    }

    if (command === "status") {
      const response = await rawApiRequest(parsed, options, "GET", "/status", undefined, false);
      await writeRawResponse(parsed, { stdout: out }, response);
      return 0;
    }

    if (command === "docs") {
      await runDocsSearch(parsed, options, out);
      return 0;
    }

    if (command === "capabilities") {
      const response = await rawApiRequest(
        parsed,
        options,
        "GET",
        "/capabilities",
        undefined,
        true,
      );
      await writeRawResponse(parsed, { stdout: out }, response);
      return 0;
    }

    if (command === "api") {
      const method = requirePositional(parsed.positional, 1, "method").toUpperCase();
      const path = apiPath(requirePositional(parsed.positional, 2, "path"));
      const body = await readJsonInput(getString(parsed.options, "data"));
      const response = await rawApiRequest(parsed, options, method, path, body, path !== "/status");
      await writeRawResponse(parsed, { stdout: out }, response);
      return 0;
    }

    if (command === "skills") {
      await runSkills(parsed, options, out);
      return 0;
    }

    if (command === "login") {
      await runLogin(parsed, options, out);
      return 0;
    }

    if (command === "logout") {
      await runLogout(parsed, options, out);
      return 0;
    }

    const listsOrganizations = command === "organization" && parsed.positional[1] === "list";
    const client = await createClient(
      parsed,
      options,
      listsOrganizations ? "credential" : "organization",
    );
    if (command === "organization") await runOrganization(client, parsed, out);
    else if (command === "automations") await runAutomations(client, parsed, out);
    else if (command === "domains") await runDomains(client, parsed, out);
    else if (command === "mailboxes") await runMailboxes(client, parsed, out);
    else if (command === "members") await runMembers(client, parsed, out);
    else if (command === "inbox") await runInbox(client, parsed, out);
    else if (command === "messages") await runMessages(client, parsed, out);
    else if (command === "threads") await runThreads(client, parsed, out);
    else if (command === "scheduled-messages") await runScheduledMessages(client, parsed, out);
    else if (command === "reply-scans") await runReplyScans(client, parsed, out);
    else if (command === "webhooks") await runWebhooks(client, parsed, out);
    else if (command === "event-queues") await runEventQueues(client, parsed, out);
    else if (command === "transactional-domains")
      await runTransactionalDomains(client, parsed, out);
    else if (command === "transactional-senders")
      await runTransactionalSenders(client, parsed, out);
    else if (command === "smtp-credentials") await runSmtpCredentials(client, parsed, out);
    else if (command === "suppressions") await runSuppressions(client, parsed, out);
    else if (command === "customers") await runCustomers(client, parsed, out);
    else if (command === "templates") await runTemplates(client, parsed, out);
    else if (command === "newsletters") await runNewsletters(client, parsed, out);
    else if (command === "newsletter-assets")
      await runNewsletterAssets(client, parsed, out, options.fetch ?? globalThis.fetch);
    else if (command === "newsletter-sender-identities")
      await runNewsletterSenderIdentities(client, parsed, out);
    else if (command === "newsletter-flows") await runNewsletterFlows(client, parsed, out);
    else if (command === "newsletter-domains") await runNewsletterDomains(client, parsed, out);
    else if (command === "audiences") await runAudiences(client, parsed, out);
    else if (command === "calendar") await runCalendar(client, parsed, out);
    else if (command === "files") await runFiles(client, parsed, out);
    else if (command === "booking-settings") await runBookingSettings(client, parsed, out);
    else if (command === "bookings") await runBookings(client, parsed, out);
    else if (command === "booking-pages") await runBookingPages(client, parsed, out);
    else if (command === "booking-links") await runBookingLinks(client, parsed, out);
    else throw new CliUsageError(`Unknown command: ${command}.`);
    return 0;
  } catch (err) {
    writeError(err, errOut);
    return 1;
  }
}

async function runOrganization(
  client: ShipmailClient,
  parsed: ParsedArgs,
  out: Output,
): Promise<void> {
  const subcommand = parsed.positional[1];
  if (subcommand === "list") return writeJson(out, await client.organization.list());
  if (subcommand === "access") return writeJson(out, await client.organization.access());
  if (subcommand === "get") return writeJson(out, await client.organization.get());
  if (subcommand === "update") {
    const zone = getRequiredString(parsed.options, "default-timezone");
    return writeJson(
      out,
      await client.organization.update({ default_timezone: zone === "none" ? null : zone }),
    );
  }
  if (subcommand === "ai-settings") {
    const action = parsed.positional[2] ?? "get";
    if (action === "get") return writeJson(out, await client.organization.getAiSettings());
    if (action === "update") {
      const models = getBoolean(parsed.options, "models-enabled");
      if (models === undefined) {
        throw new CliUsageError(
          "Pass --models-enabled true|false. automatic_send_enabled is read-only.",
        );
      }
      return writeJson(out, await client.organization.updateAiSettings({ models_enabled: models }));
    }
  }
  throw new CliUsageError("Unknown organization command.");
}

async function main(): Promise<void> {
  const code = await runCli(process.argv.slice(2));
  exit(code);
}

export function isMainModule(
  moduleUrl: string = import.meta.url,
  argvPath: string | undefined = process.argv[1],
): boolean {
  if (!argvPath) return false;
  return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(argvPath);
}

if (isMainModule()) {
  void main();
}
