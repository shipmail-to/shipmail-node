import type {
  ApiErrorBody,
  DataMode,
  EmailRecipientInput,
  MessageSource,
  MessageStatus,
  PaginationParams,
  SandboxOutcome,
} from "./common.js";
import type { SendMessageTemplate } from "./template.js";

export type MessageRuleDisposition = {
  readonly matched_rule_ids: readonly string[];
  readonly stop_rule_id: string | null;
};

export type SendArchiveStatus = "not_requested" | "pending" | "done" | "failed" | "cancelled";

export type Message = {
  /** Archive status reported by reply endpoints. */
  readonly archive?: SendArchiveStatus;
  readonly object: "message";
  readonly id: string;
  readonly mailbox_id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string | null;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string | null;
  readonly source_rfc_message_id: string | null;
  readonly delivered_rfc_message_id: string | null;
  readonly client_reference: string | null;
  /** The `POST /messages/batch` request this message came from, or `null`. */
  readonly batch_id: string | null;
  readonly metadata: Readonly<Record<string, string | number | boolean | null>>;
  readonly headers: readonly OutboundHeader[];
  readonly subject: string | null;
  readonly from_address: string | null;
  readonly to_addresses:
    | readonly { readonly address: string; readonly name?: string | null }[]
    | null;
  readonly cc_addresses:
    | readonly { readonly address: string; readonly name?: string | null }[]
    | null;
  readonly bcc_addresses:
    | readonly { readonly address: string; readonly name?: string | null }[]
    | null;
  readonly attachments:
    | readonly { readonly filename: string; readonly size: number; readonly content_type: string }[]
    | null;
  readonly source: MessageSource;
  readonly mode: DataMode;
  readonly status: MessageStatus;
  readonly rule_disposition: MessageRuleDisposition | null;
  readonly scheduled_at: string | null;
  readonly cancel_if_replied?: boolean | undefined;
  readonly created_at: string;
  readonly updated_at: string;
};

/**
 * Returned with HTTP 202 instead of a `Message` when the API key holds email to outside addresses
 * for review and a recipient is outside the organization's own domains. Nothing was sent: the
 * email was saved as a draft in the sending mailbox, and a person reviews and sends it from
 * Shipmail.
 */
export type HeldMessage = {
  readonly object: "held_message";
  readonly status: "held_for_review";
  /** The draft the email was saved as, in the sending mailbox. */
  readonly draft_id: string;
  readonly mailbox_id: string;
  /** The To, Cc and Bcc addresses outside the organization's own domains. */
  readonly external_recipients: readonly string[];
  /**
   * The `client_reference` the send named. It is kept with the draft, with `metadata` and
   * `track_reply`, and applied to the message a person sends from it.
   */
  readonly client_reference: string | null;
  /** The `POST /messages/batch` request this hold came from, or `null`. */
  readonly batch_id: string | null;
};

/** True when a send or reply was held for review as a draft instead of being sent. */
export function isHeldMessage(value: MessageBatchItem): value is HeldMessage {
  return value.object === "held_message";
}

/** A batch item that was refused. The other items of the batch were still processed. */
export type MessageBatchItemError = {
  readonly object: "error";
  /** The item's position in the request's `messages` array. */
  readonly index: number;
  /** The HTTP status this item alone would have had. */
  readonly status: number;
  readonly error: ApiErrorBody["error"];
};

/** One result per batch item: sent or scheduled, held for review, or refused. */
export type MessageBatchItem = Message | HeldMessage | MessageBatchItemError;

export type MessageBatch = {
  readonly object: "message_batch";
  readonly batch_id: string;
  /** One result per item, in request order. */
  readonly data: readonly MessageBatchItem[];
};

export const MAX_MESSAGE_BATCH_SIZE = 50;

export type SendMessageBatchParams = {
  /** 1 to `MAX_MESSAGE_BATCH_SIZE` messages, each a `send` body. */
  readonly messages: readonly SendMessageParams[];
};

/** True when a batch item was refused instead of being sent or held. */
export function isMessageBatchItemError(value: MessageBatchItem): value is MessageBatchItemError {
  return value.object === "error";
}

export type Attachment = {
  readonly filename: string;
  readonly content: string;
  readonly content_type?: string | undefined;
};

export type StagedAttachment = {
  readonly object: "staged_attachment";
  readonly id: string;
  readonly mailbox_id: string;
  readonly filename: string;
  readonly content_type: string;
  readonly size: number;
  readonly sha256: string;
  readonly expires_at: string;
};

export type StageAttachmentParams = {
  readonly filename: string;
  readonly data: ArrayBuffer | Uint8Array;
  readonly content_type?: string | undefined;
};

export type PrepareStagedAttachmentUploadParams = {
  readonly filename: string;
  readonly content_type: string;
  readonly size: number;
  readonly sha256: string;
};

export type StagedAttachmentUpload = {
  readonly object: "staged_attachment_upload";
  readonly mailbox_id: string;
  readonly filename: string;
  readonly content_type: string;
  readonly size: number;
  readonly sha256: string;
  readonly upload_url: string;
  readonly expires_at: string;
};

export type OutboundHeader = {
  readonly name: string;
  readonly value: string;
};

export type MessageMetadata = Readonly<Record<string, string | number | boolean | null>>;

type SendMessageCommonParams = {
  readonly mailbox_id?: string | undefined;
  /**
   * Sending mailbox: `hello@example.com` or `Acme Support <hello@example.com>`.
   * For a transactional sender, pass the bare sender address. Shipmail adds its name, and its
   * Reply-To unless you set `reply_to`.
   */
  readonly from?: string | undefined;
  readonly to: readonly EmailRecipientInput[];
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly bcc?: readonly EmailRecipientInput[] | undefined;
  readonly reply_to?: EmailRecipientInput | undefined;
  readonly in_reply_to?: string | undefined;
  readonly references?: readonly string[] | undefined;
  /**
   * Base64 attachments, at most 20. The whole email can be up to 10 MB, attachments and encoding
   * included; a larger one is refused with 422. The only attachments a transactional sender takes.
   */
  readonly attachments?: readonly Attachment[] | undefined;
  /** Up to 20 staged files of 25 MB each, from a mailbox. Transactional senders refuse them. */
  readonly staged_attachment_ids?: readonly string[] | undefined;
  readonly client_reference?: string | undefined;
  readonly metadata?: MessageMetadata | undefined;
  readonly source_rfc_message_id?: string | undefined;
  readonly headers?: readonly OutboundHeader[] | undefined;
  /** Adds OTP-Token and derives missing text from HTML. Include the same code in each body. */
  readonly verification_code?: { readonly code: string; readonly origin: string } | undefined;
  readonly scheduled_at?: string | undefined;
  readonly cancel_if_replied?: boolean | undefined;
  readonly track_reply?: boolean | undefined;
  readonly add_signature?: boolean | undefined;
  readonly sandbox_outcome?: SandboxOutcome | undefined;
};

// Either a subject with html and/or text, or a stored template, which supplies all three.
export type SendMessageParams = SendMessageCommonParams &
  (
    | {
        readonly subject: string;
        readonly html?: string | undefined;
        readonly text?: string | undefined;
        readonly template?: undefined;
      }
    | {
        readonly template: SendMessageTemplate;
        readonly subject?: undefined;
        readonly html?: undefined;
        readonly text?: undefined;
      }
  );

export type ScheduledMessageRecipient = {
  readonly address: string;
  readonly name?: string | null;
};

export type ScheduledMessageAttachment = {
  readonly filename: string;
  readonly size: number;
  readonly content_type: string;
};

export type ScheduledMessageUploadedAttachment = {
  readonly blob_id: string;
  readonly filename: string;
  readonly content_type: string;
  readonly size: number;
};

export type ScheduledMessage = {
  readonly object: "scheduled_message";
  readonly id: string;
  readonly scheduled_message_id: string;
  // `settling`: a send attempt may already have gone out and is being checked; the message cannot
  // be updated or cancelled until that resolves. Absent from servers older than this field.
  readonly status?: "scheduled" | "settling" | "cancelled" | undefined;
  readonly cancel_if_replied?: boolean | undefined;
  readonly cancel_reason?: "recipient_replied" | null | undefined;
  readonly kind: "scheduled" | "undo";
  readonly mailbox_id: string;
  readonly mailbox_address: string;
  readonly from_address: string;
  readonly identity_id: string;
  readonly mode: DataMode;
  readonly subject: string;
  readonly to: readonly ScheduledMessageRecipient[];
  readonly cc: readonly ScheduledMessageRecipient[];
  readonly bcc: readonly ScheduledMessageRecipient[];
  readonly attachments: readonly ScheduledMessageAttachment[];
  readonly scheduled_at: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly last_error: string | null;
  readonly draft_email_id?: string | undefined;
  readonly from_name?: string | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  readonly in_reply_to?: string | null | undefined;
  readonly references?: readonly string[] | undefined;
  readonly uploaded_attachments?: readonly ScheduledMessageUploadedAttachment[] | undefined;
};

export type ScheduledMessageList = {
  readonly object: "scheduled_message_list";
  readonly data: readonly ScheduledMessage[];
  readonly total: number;
};

export type ListScheduledMessagesParams = {
  readonly include_held?: boolean | undefined;
  readonly include_cancelled?: boolean | undefined;
  readonly search?: string | undefined;
  readonly limit?: number | undefined;
};

export type UpdateScheduledMessageParams =
  | { readonly cancel_if_replied: boolean; readonly scheduled_at?: undefined }
  | ReplaceScheduledMessageParams;

type ReplaceScheduledMessageParams = {
  readonly cancel_if_replied?: boolean | undefined;
  readonly to: readonly EmailRecipientInput[];
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly bcc?: readonly EmailRecipientInput[] | undefined;
  readonly subject: string;
  readonly html?: string | undefined;
  readonly text?: string | undefined;
  readonly in_reply_to?: string | undefined;
  readonly references?: readonly string[] | undefined;
  readonly staged_attachment_ids?: readonly string[] | undefined;
  readonly scheduled_at: string;
};

export type ListMessagesParams = PaginationParams &
  (
    | {
        readonly mailbox_id: string;
        readonly client_reference?: string | undefined;
        readonly batch_id?: string | undefined;
      }
    | {
        readonly mailbox_id?: string | undefined;
        readonly client_reference: string;
        readonly batch_id?: string | undefined;
      }
    | {
        readonly mailbox_id?: string | undefined;
        readonly client_reference?: string | undefined;
        /** Messages sent by one `POST /messages/batch` request. */
        readonly batch_id: string;
      }
  );

export type MessageAnalytics = {
  readonly object: "message_analytics";
  readonly id: string;
  readonly mailbox_id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string | null;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string | null;
  readonly client_reference: string | null;
  readonly direction: "inbound" | "outbound";
  readonly contact_addresses: readonly string[];
  readonly recipient_count: number;
  readonly attachment_count: number;
  readonly source: MessageSource;
  readonly mode: DataMode;
  readonly status: MessageStatus;
  readonly scheduled_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export type ListMessageAnalyticsParams = PaginationParams & {
  readonly updated_after?: string | undefined;
  readonly updated_before?: string | undefined;
};

export type MessageAnalyticsPage = {
  readonly data: readonly MessageAnalytics[];
  readonly pagination: {
    readonly next_cursor: string | null;
    readonly has_more: boolean;
    readonly limit: number;
    readonly snapshot_at: string;
  };
};

export type ReplyToMessageParams = {
  /** Archive the conversation after confirmed submission. Requires messages:write. */
  readonly archive?: boolean | undefined;
  readonly html?: string | undefined;
  readonly text?: string | undefined;
  readonly to: readonly EmailRecipientInput[];
  readonly attachments?: readonly Attachment[] | undefined;
  readonly staged_attachment_ids?: readonly string[] | undefined;
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly bcc?: readonly EmailRecipientInput[] | undefined;
  readonly client_reference?: string | undefined;
  readonly metadata?: MessageMetadata | undefined;
  readonly source_rfc_message_id?: string | undefined;
  readonly headers?: readonly OutboundHeader[] | undefined;
  readonly scheduled_at?: string | undefined;
  readonly cancel_if_replied?: boolean | undefined;
  readonly track_reply?: boolean | undefined;
  readonly add_signature?: boolean | undefined;
  readonly sandbox_outcome?: SandboxOutcome | undefined;
};

export type InjectSandboxInboundParams = {
  readonly from: EmailRecipientInput;
  readonly to?: readonly EmailRecipientInput[] | undefined;
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly subject: string;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  readonly message_id?: string | undefined;
  readonly in_reply_to?: string | undefined;
  readonly references?: readonly string[] | undefined;
  readonly received_at?: string | undefined;
  readonly headers?: readonly OutboundHeader[] | undefined;
};

export type CalendarInvitationResponse = "accepted" | "tentative" | "declined";

export type RespondToInvitationParams = {
  readonly response: CalendarInvitationResponse;
};

export type CalendarInvitationResponseResult = {
  readonly object: "invitation_response";
  readonly message_id: string;
  readonly response: CalendarInvitationResponse;
  /** Whether the reply reached the organizer. It is sent only when the organizer sent the invitation. */
  readonly replied: boolean;
  readonly calendar_event_id: string | null;
};
