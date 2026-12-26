import type { EmailRecipientInput, PaginationParams } from "./common.js";
import type { ReplyTarget } from "./customer.js";
import type { Message, SendArchiveStatus } from "./message.js";

export type AutoReply = {
  readonly enabled: boolean;
  readonly subject: string | null;
  readonly body: string | null;
  readonly from_date: string | null;
  readonly to_date: string | null;
};

export type MailboxSuspensionReason = "billing" | "manual" | "security" | "abuse";

export type Mailbox = {
  readonly object: "mailbox";
  readonly id: string;
  readonly domain_id: string;
  /** The part before the @. */
  readonly address: string;
  /** The full address, such as hello@example.com. */
  readonly email: string;
  readonly display_name: string | null;
  readonly suspended_at: string | null;
  readonly suspension_reasons: readonly MailboxSuspensionReason[];
  readonly auto_reply: AutoReply;
  /** Hold suspicious or unscannable message content from non-review API credentials. */
  readonly agent_security_hold: boolean;
  readonly created_at: string;
  readonly updated_at: string;
};

export type MailboxExportStatus = "pending" | "processing" | "completed" | "failed" | "expired";

export type MailboxExportErrorCode = "source_unavailable" | "snapshot_changed" | "export_failed";

export type MailboxExport = {
  readonly object: "mailbox_export";
  readonly id: string;
  readonly mailbox_id: string;
  readonly status: MailboxExportStatus;
  readonly format: "zip";
  readonly format_version: number;
  readonly file_size: number | null;
  readonly message_count: number | null;
  readonly folder_count: number | null;
  readonly error_code: MailboxExportErrorCode | null;
  readonly download_url: string | null;
  readonly download_url_expires_at: string | null;
  readonly expires_at: string | null;
  readonly created_at: string;
  readonly started_at: string | null;
  readonly completed_at: string | null;
};

export type MailboxAppPasswordState =
  | "pending_create"
  | "active"
  | "pending_revoke"
  | "revoked"
  | "failed";

export type MailboxAppPasswordPurpose = "operator_client";

export type MailboxAppPassword = {
  readonly object: "mailbox_app_password";
  readonly id: string;
  readonly mailbox_id: string;
  readonly name: string;
  readonly state: MailboxAppPasswordState;
  readonly purpose: MailboxAppPasswordPurpose;
  readonly expires_at: string | null;
  readonly allowed_cidrs: readonly string[];
  readonly last_used_at: string | null;
  readonly created_at: string;
  readonly revoked_at: string | null;
};

export type CreatedMailboxAppPassword = MailboxAppPassword & {
  readonly secret: string;
};

export type MailboxAppPasswordList = {
  readonly object: "list";
  readonly data: readonly MailboxAppPassword[];
};

export type CreateMailboxAppPasswordParams = {
  readonly name: string;
  /** Up to one year ahead. Null never expires. Without a value it lasts 90 days. */
  readonly expires_at?: string | null | undefined;
  readonly allowed_cidrs?: readonly string[] | undefined;
};

export type MailboxFolder = {
  readonly object: "mailbox_folder";
  readonly id: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly role: string | null;
  readonly kind: "custom" | "system";
  readonly total_emails: number;
  readonly unread_emails: number;
  readonly unread_threads: number;
  readonly sort_order: number;
};

export type MailboxFolders = {
  readonly object: "mailbox_folders";
  readonly mailbox_id: string;
  readonly address: string;
  readonly data: readonly MailboxFolder[];
};

export type MailboxIdentity = {
  readonly object: "mailbox_identity";
  readonly id: string;
  readonly name: string;
  readonly email: string;
};

export type MailboxIdentities = {
  readonly object: "mailbox_identities";
  readonly mailbox_id: string;
  readonly address: string;
  readonly data: readonly MailboxIdentity[];
};

export type InboxEmailHeader = {
  readonly name: string | null;
  readonly email: string | null;
};

export type InboxKeyword = "$flagged" | "$seen" | "$draft" | "$answered" | "$forwarded";

export type InboxAttachment = {
  readonly part_id: string;
  readonly blob_id: string;
  readonly name: string | null;
  readonly content_type: string;
  readonly size: number;
  readonly download_path: string;
};

export type InboxMessageSecurityRiskCode =
  | "instruction_override"
  | "prompt_or_secret_disclosure"
  | "role_override"
  | "covert_instruction"
  | "hidden_html_instruction"
  | "context_exfiltration"
  | "oversized_untrusted_content"
  | "unauthorized_action";

export type InboxMessageSecurity = {
  readonly status: "flagged" | "not_flagged" | "not_scanned";
  readonly risk_codes: readonly InboxMessageSecurityRiskCode[];
  readonly scanner: "pattern_v1";
  /** Exact hash to pass back when releasing the currently fetched message snapshot. */
  readonly content_sha256: string;
  readonly review: {
    readonly decision: "released";
    readonly released_at: string;
    readonly released_by: "user" | "api_key";
  } | null;
};

export type InboxBodyPart = {
  readonly part_id: string;
  readonly type: string;
};

export type InboxBodyValue = {
  readonly value: string;
  readonly is_encoding_problem: boolean;
};

export type EmailAuthVerdict =
  | "pass"
  | "fail"
  | "softfail"
  | "neutral"
  | "none"
  | "temperror"
  | "permerror"
  | "policy"
  | "unknown";

export type EmailAuthenticationResults = {
  readonly spf: EmailAuthVerdict;
  readonly dkim: EmailAuthVerdict;
  readonly dmarc: EmailAuthVerdict;
  readonly spam: {
    readonly isSpam: boolean | null;
    readonly scoreMilli: number | null;
  };
  readonly raw: {
    readonly authenticationResults: string | null;
    readonly receivedSpf: string | null;
    readonly spamStatus: string | null;
  };
};

export type InboxMessage = {
  readonly object: "inbox_message";
  readonly id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string | null;
  readonly mailbox_id: string;
  readonly address: string;
  readonly folder_ids: readonly string[];
  readonly keywords: Readonly<Record<string, boolean>>;
  readonly from: readonly InboxEmailHeader[] | null;
  readonly to: readonly InboxEmailHeader[] | null;
  readonly subject: string | null;
  readonly received_at: string;
  readonly preview: string;
  readonly has_attachment: boolean;
  readonly size: number;
  readonly authentication_results: EmailAuthenticationResults | null;
  readonly security: InboxMessageSecurity;
  /** What kind of mail it is, from its headers, sender and subject. A hint for routing, not a security decision. `null` while the message is held. */
  readonly category: InboxMessageCategory | null;
  /** The day an out-of-office sender says they are back, as `YYYY-MM-DD`. `null` otherwise. */
  readonly out_of_office_until: string | null;
  /**
   * For `out_of_office` and `auto_reply` mail, up to 5 addresses the reply names, such as a
   * colleague to contact instead. Leaves out the sender, the receiving mailbox and your own
   * domains. `null` for any other category and while the message is held.
   */
  readonly mentioned_contacts: readonly InboxMentionedContact[] | null;
  /**
   * The sign-in, verification or one-time code the message carries, such as `482913`. `null`
   * when there is none, for drafts, for a message in Junk and while the message is held.
   */
  readonly verification_code: string | null;
};

export type InboxMentionedContact = {
  readonly email: string;
  /** Only when the reply writes it right next to the address, as in `Jane Doe <jane@example.com>`. */
  readonly name: string | null;
};

export type InboxMessageSecurityReview = {
  readonly object: "inbox_message_security_review";
  readonly mailbox_id: string;
  readonly message_id: string;
  readonly security: InboxMessageSecurity;
};

export type InboxMessageCategory =
  | "human"
  | "out_of_office"
  | "auto_reply"
  | "bounce"
  | "bulk"
  | "notification";

export type InboxFullMessage = Omit<InboxMessage, "object"> & {
  readonly object: "inbox_message_full";
  readonly cc: readonly InboxEmailHeader[] | null;
  readonly reply_to: readonly InboxEmailHeader[] | null;
  readonly message_id: readonly string[] | null;
  readonly in_reply_to: readonly string[] | null;
  readonly references: readonly string[] | null;
  readonly body_values: Readonly<Record<string, InboxBodyValue>>;
  readonly text_body: readonly InboxBodyPart[];
  readonly html_body: readonly InboxBodyPart[];
  readonly attachments: readonly InboxAttachment[];
  /** What the sender newly wrote, without quoted history or signature. `null` when nothing is left. */
  readonly reply_text: string | null;
};

/** What a bounce or other delivery report (RFC 3464) says, for the first failed recipient or else the first. */
export type DeliveryStatus = {
  /** Enhanced status code, such as `5.1.1`. */
  readonly status: string | null;
  /** `failed`, `delayed`, `delivered`, `relayed` or `expanded`. */
  readonly action: string | null;
  readonly diagnostic_code: string | null;
  readonly final_recipient: string | null;
  readonly reporting_mta: string | null;
};

/** One message read by id. Lists and threads do not carry `delivery_status`. */
export type InboxMessageDetail = InboxFullMessage & {
  /** Parsed from a delivery report's message/delivery-status part. Null for other messages and for held ones. */
  readonly delivery_status: DeliveryStatus | null;
};

export type InboxMessages = {
  readonly object: "inbox_messages";
  readonly mailbox_id: string;
  readonly address: string;
  readonly data: readonly InboxFullMessage[];
  /** Messages in Junk that match the other filters, when a folder filter leaves Junk out. Null otherwise. */
  readonly junk_total: number | null;
  /** True during a rebuild for live messages filtered by search_text, from, to, or subject. Results may be incomplete. */
  readonly search_index_incomplete?: true;
  readonly pagination: {
    readonly limit: number;
    readonly total: number;
    readonly has_more: boolean;
    readonly next_cursor: string | null;
  };
};

export const INBOX_THREAD_ATTENTION_STATES = [
  "needs_reply",
  "waiting_on_them",
  "done",
  "follow_up_due",
  "delivery_failed",
  "no_action",
] as const;

export type InboxThreadAttentionState = (typeof INBOX_THREAD_ATTENTION_STATES)[number];

/** The attention filters `threads.list` and `mailboxes.listInboxThreads` share. */
export type AttentionFilters = {
  /** One state or several. */
  readonly attention_state?:
    | InboxThreadAttentionState
    | readonly InboxThreadAttentionState[]
    | undefined;
  /**
   * ISO 8601 date-time with an offset. Only threads whose `attention_since`, or last message time
   * when it is `null`, is at or after it.
   */
  readonly after?: string | undefined;
  /** ISO 8601 date-time with an offset. Only threads whose same time is before it. */
  readonly before?: string | undefined;
};

export type InboxThreadSummary = {
  readonly object: "inbox_thread_summary";
  readonly id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string;
  readonly attention_state: InboxThreadAttentionState;
  readonly version: number;
  readonly attention_since: string | null;
  readonly done_at: string | null;
  readonly follow_up_at: string | null;
  readonly assigned_member_id: string | null;
  /** Teammates who follow the conversation. The assignee is never one of them. */
  readonly follower_member_ids: readonly string[];
  readonly subject: string | null;
  readonly latest_from_address: string | null;
  readonly message_count: number;
  readonly first_message_at: string;
  readonly last_message_at: string;
  readonly latest_message_id: string | null;
  readonly latest_email_id: string | null;
  readonly latest_inbound_message_id: string | null;
  readonly latest_inbound_email_id: string | null;
  readonly latest_inbound_at: string | null;
  readonly latest_outbound_message_id: string | null;
  readonly latest_outbound_email_id: string | null;
  readonly latest_outbound_at: string | null;
  /** The customer this conversation belongs to, if any. */
  readonly customer_id: string | null;
  /** The open reply clock. Null when no reply is owed or reply times are off. */
  readonly reply_target: ReplyTarget | null;
};

export type InboxThreads = {
  readonly object: "inbox_threads";
  /** Reserved for index-backed results. The thread attention queue uses database results during a search index rebuild. */
  readonly search_index_incomplete?: true;
  readonly mailbox_id: string;
  readonly data: readonly InboxThreadSummary[];
  readonly summary: Readonly<Record<InboxThreadAttentionState, number>>;
  readonly pagination: {
    readonly limit: number;
    readonly has_more: boolean;
    readonly next_cursor: string | null;
    readonly snapshot_at: string;
  };
};

export type InboxThreadAttentionResult = {
  readonly object: "inbox_thread_attention";
  readonly id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string;
  readonly attention_state: InboxThreadAttentionState;
  readonly version: number;
  readonly attention_since: string | null;
  readonly done_at: string | null;
  readonly follow_up_at: string | null;
  /** The member the conversation is assigned to, or null. */
  readonly assigned_member_id: string | null;
};

export type InboxReplyDraft = {
  readonly object: "inbox_reply_draft";
  readonly id: string;
  readonly mailbox_id: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string;
  readonly based_on_message_id: string | null;
  readonly expected_version: number;
  readonly reply_mode: "reply" | "reply_all";
  readonly status: "draft" | "sending" | "sent" | "invalidated" | "failed";
  /** Empty, like `cc`, once the stored draft no longer exists (after a send or cleanup). */
  readonly to: readonly { readonly address: string; readonly name: string | null }[];
  readonly cc: readonly { readonly address: string; readonly name: string | null }[];
  /** Stored content after sanitisation. Null once the stored draft no longer exists. */
  readonly subject: string | null;
  readonly html: string | null;
  readonly text: string | null;
  /** Hash of the complete canonical subject/text/HTML snapshot. Null when content is unavailable. */
  readonly content_sha256: string | null;
  /** Whether the send quotes the answered message below the text. `html` and `text` hold only the draft's own text. */
  readonly quote_history: boolean;
  readonly sent_message_id: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly sent_at: string | null;
  /** Link for a person to review this one draft and send it, or null when the draft is not in draft status or the key is in test mode. The person must be signed in with access to the mailbox. Opening it sends nothing, and it stops working after the send. */
  readonly review_url: string | null;
  readonly attachments: readonly InboxDraftAttachment[];
};

/** Returned by create and update. Lists formatting the HTML sanitiser dropped, such as `table`. */
export type InboxReplyDraftWrite = InboxReplyDraft & {
  readonly removed_formatting: readonly string[];
};

export type InboxReplyDraftList = {
  readonly object: "list";
  readonly data: readonly InboxReplyDraft[];
};

export type InboxDraftAttachment = {
  /** Names the file in the stored draft as it is now. It changes after every update; read the draft again for current ids. */
  readonly id: string;
  readonly name: string | null;
  readonly type: string;
  readonly size: number;
};

export type InboxDraftRecipient = { readonly address: string; readonly name: string | null };

export type InboxDraft = {
  readonly object: "inbox_draft";
  /** The draft's id. It stays the same when `updateInboxDraft` corrects the draft. */
  readonly id: string;
  /** Inbox message that holds the draft now. Read it with `getInboxMessage`. It changes with every correction. */
  readonly message_id: string;
  readonly mailbox_id: string;
  readonly from: InboxDraftRecipient;
  readonly to: readonly InboxDraftRecipient[];
  readonly cc: readonly InboxDraftRecipient[];
  readonly bcc: readonly InboxDraftRecipient[];
  readonly subject: string;
  readonly html: string | null;
  readonly text: string | null;
  /** Formatting the HTML sanitiser dropped, such as `table` or `h4`. */
  readonly removed_formatting: readonly string[];
  readonly created_at: string;
  /** Link for a person to review this one draft and send it, or null for a test-mode key. The person must be signed in with access to the mailbox. Opening it sends nothing, and it stops working once the draft is sent or deleted, or a person replaces it in the inbox. A correction through the API keeps it working. */
  readonly review_url: string | null;
  readonly attachments: readonly InboxDraftAttachment[];
};

export type InboxReplyDraftSend = {
  readonly object: "inbox_reply_draft_send";
  readonly draft_id: string;
  readonly status: InboxReplyDraft["status"];
  readonly message: Message;
  readonly archive: SendArchiveStatus;
};

export type InboxThread = {
  readonly object: "inbox_thread";
  readonly mailbox_id: string;
  readonly address: string;
  /** @deprecated The mail server's thread ID. Still supported and unchanged; store `conversation_id`. */
  readonly thread_id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `thread_id`. */
  readonly conversation_id: string | null;
  /** Current conversation version. Pass it as `expected_version` to `createInboxReplyDraft`. */
  readonly version: number | null;
  readonly customer_id: string | null;
  readonly reply_target: ReplyTarget | null;
  readonly data: readonly InboxFullMessage[];
};

export type InboxMessageAction = {
  readonly object: "inbox_message_action";
  readonly mailbox_id: string;
  readonly address: string;
  readonly message_id: string;
  readonly ok: true;
  /** Folders and keywords read back after the change. Null when the message could not be read. */
  readonly folder_ids: readonly string[] | null;
  readonly keywords: Readonly<Record<string, boolean>> | null;
};

export type MailboxRuleMatchMode = "all" | "any";

export type MailboxRuleCondition =
  | {
      readonly type:
        | "from_is"
        | "from_contains"
        | "recipient_is"
        | "recipient_contains"
        | "plus_tag_is"
        | "subject_contains";
      readonly value: string;
    }
  | { readonly type: "has_attachment" | "list_unsubscribe_exists" }
  | {
      readonly type: "group";
      readonly match_mode: MailboxRuleMatchMode;
      readonly conditions: readonly MailboxRuleCondition[];
    };

export type MailboxRuleMoveTarget =
  | { readonly kind: "system"; readonly role: "inbox" | "archive" | "junk" | "trash" }
  | { readonly kind: "custom"; readonly folder_id: string };

export type MailboxRuleAction =
  | { readonly type: "move"; readonly target: MailboxRuleMoveTarget }
  | { readonly type: "mark_read" }
  | { readonly type: "star" }
  | { readonly type: "send_webhook" }
  | { readonly type: "assign"; readonly member_id: string }
  /**
   * Forwards a copy to one of the mailbox's forwarding destinations. A pending destination
   * receives nothing until it is confirmed.
   */
  | { readonly type: "forward"; readonly forwarding_id: string };

export type MailboxRule = {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly position: number;
  readonly match_mode: MailboxRuleMatchMode;
  readonly stop: boolean;
  readonly conditions: readonly MailboxRuleCondition[];
  readonly actions: readonly MailboxRuleAction[];
};

export type MailboxRuleFolder = {
  readonly id: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly role: string | null;
  readonly kind: "custom" | "system";
};

export type MailboxRules = {
  readonly object: "mailbox_rules";
  readonly mailbox_id: string;
  readonly address: string;
  readonly rules: readonly MailboxRule[];
  readonly folders: readonly MailboxRuleFolder[];
};

export type MailboxForwarding = {
  readonly object: "mailbox_forwarding";
  readonly id: string;
  readonly mailbox_id: string;
  readonly destination: string;
  readonly sender: string | null;
  readonly recipient: string | null;
  /** Forwards only the mail an inbox rule with a forward action sends to it. */
  readonly rules_only: boolean;
  /** Bounces and automatic replies stay in the mailbox and are not forwarded. */
  readonly skip_automated: boolean;
  readonly status: "pending" | "active";
  readonly verification_sent_at: string | null;
  readonly verified_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export type MailboxForwardingList = {
  readonly object: "mailbox_forwarding_list";
  readonly mailbox_id: string;
  readonly data: readonly MailboxForwarding[];
};

export type MailboxAlias = {
  readonly object: "mailbox_alias";
  readonly id: string;
  readonly mailbox_id: string;
  readonly domain_id: string;
  /** The local part, as for a mailbox: `sales` for `sales@example.com`. */
  readonly address: string;
  /** The full address the alias receives mail on. */
  readonly email: string;
  readonly created_at: string;
};

export type MailboxAliasList = {
  readonly object: "mailbox_alias_list";
  readonly mailbox_id: string;
  readonly data: readonly MailboxAlias[];
};

export type CreateMailboxAliasParams = {
  /** The local part of the alias, such as `sales`. */
  readonly address: string;
  /** A domain of your organization. Defaults to the mailbox's own domain. */
  readonly domain_id?: string | undefined;
};

export type CreateMailboxForwardingParams = {
  readonly destination: string;
  readonly sender?: string | null | undefined;
  readonly recipient?: string | null | undefined;
  /**
   * Forward nothing by itself: only inbox rules that name this destination send mail to it.
   * Cannot be combined with `sender` or `recipient`.
   */
  readonly rules_only?: boolean | undefined;
  /**
   * Keep bounces and automatic replies in the mailbox instead of forwarding them. Defaults to
   * `true` for a new destination; left out, an existing one keeps its setting. Sending a
   * destination with only this value changed updates it in place without a new confirmation
   * email; a pending one keeps its confirmation link.
   */
  readonly skip_automated?: boolean | undefined;
};

type CreateMailboxBaseParams = {
  readonly domain_id: string;
  readonly address: string;
  readonly display_name?: string | undefined;
};

export type CreateMailboxParams = CreateMailboxBaseParams &
  (
    | { readonly password: string; readonly generate_password?: never }
    | { readonly password?: never; readonly generate_password: true }
  );

export type UpdateMailboxParams = {
  readonly display_name?: string | null | undefined;
  readonly agent_security_hold?: boolean | undefined;
};

export type CreateMailboxFolderParams = {
  readonly name: string;
  readonly parent_id: string | null;
};

export type UpdateMailboxFolderParams = {
  readonly name: string;
};

export type ResetMailboxPasswordParams = {
  readonly password: string;
};

export type ListMailboxesParams = PaginationParams & {
  readonly domain_id?: string | undefined;
};

export type ListInboxMessagesParams = {
  readonly folder_id?: string | undefined;
  readonly folder_role?:
    | "inbox"
    | "starred"
    | "sent"
    | "drafts"
    | "archive"
    | "junk"
    | "trash"
    | undefined;
  readonly search_text?: string | undefined;
  /** Matches the From name or address. */
  readonly from?: string | undefined;
  /** Matches the To recipients by name or address. Cc and Bcc are not searched. */
  readonly to?: string | undefined;
  readonly subject?: string | undefined;
  /** `true` for messages with an attachment, `false` for messages without one. */
  readonly has_attachment?: boolean | undefined;
  readonly cursor?: string | undefined;
  readonly after?: string | undefined;
  readonly before?: string | undefined;
  readonly limit?: number | undefined;
  readonly has_keyword?: InboxKeyword | undefined;
  readonly not_keyword?: InboxKeyword | undefined;
  /**
   * `true` for messages without `$seen` (the same as `not_keyword: "$seen"`), `false` for messages
   * with it. In a per-person mailbox this is the team's read state, as in the stored unread counts.
   */
  readonly unread?: boolean | undefined;
};

/** With `sort_by: "last_message_at"`, `after` and `before` bound the last message time. */
export type ListInboxThreadsParams = AttentionFilters & {
  /**
   * `true` for threads with at least one Inbox message without `$seen`, `false` for threads with
   * none. In a per-person mailbox this is the team's read state, as in the stored unread counts.
   */
  /** true includes all attention states unless attention_state is set. */
  readonly unread?: boolean | undefined;
  readonly sort_by?: "attention_since" | "last_message_at" | undefined;
  readonly order?: "asc" | "desc" | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
};

export type CreateInboxDraftParams = {
  /** Sign this draft now, or pass false to suppress the automatic signature for this message. */
  readonly add_signature?: boolean | undefined;
  readonly to: readonly EmailRecipientInput[];
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly bcc?: readonly EmailRecipientInput[] | undefined;
  readonly subject?: string | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  /** Files uploaded through the staged attachment flow. A draft-only key may upload them. */
  readonly staged_attachment_ids?: readonly string[] | undefined;
};

/**
 * A file a draft should carry after an update: one it has now, by its current `id`, or a staged
 * upload.
 */
export type DraftAttachmentSelection =
  | { readonly id: string }
  | { readonly staged_attachment_id: string };

/** Name only what changes. text or html replaces the whole body, and files stay unless attachments is given. */
export type UpdateInboxDraftParams = {
  /** Sign this draft now, or pass false to suppress the automatic signature for this message. */
  readonly add_signature?: boolean | undefined;
  readonly to?: readonly EmailRecipientInput[] | undefined;
  readonly cc?: readonly EmailRecipientInput[] | undefined;
  readonly bcc?: readonly EmailRecipientInput[] | undefined;
  readonly subject?: string | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  /** Replaces the draft's files, in this order, at most 20 and 25 MB in total. `[]` removes them all. */
  readonly attachments?: readonly DraftAttachmentSelection[] | undefined;
};

export type CreateInboxReplyDraftParams = {
  /** Sign this draft now, or pass false to suppress the automatic signature for this message. */
  readonly add_signature?: boolean | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  readonly reply_mode?: "reply" | "reply_all" | undefined;
  /** Quote the answered message below your text when the draft is sent. Defaults to false. */
  readonly quote_history?: boolean | undefined;
  readonly expected_version: number;
  /** Files uploaded through the staged attachment flow. A draft-only key may upload them. */
  readonly staged_attachment_ids?: readonly string[] | undefined;
};

/**
 * The new body replaces the old one. HTML alone derives the text part; text alone makes a
 * plain-text draft. Send html, text, attachments or quote_history; without html and text the body
 * stays.
 */
export type UpdateInboxReplyDraftParams = {
  /** Sign this draft now, or pass false to suppress the automatic signature for this message. */
  readonly add_signature?: boolean | undefined;
  readonly text?: string | undefined;
  readonly html?: string | undefined;
  /** Replaces the draft's files, in this order, at most 20 and 25 MB in total. `[]` removes them all. */
  readonly attachments?: readonly DraftAttachmentSelection[] | undefined;
  /** Turn the quote of the answered message on or off. A change makes an earlier `content_sha256` stale. */
  readonly quote_history?: boolean | undefined;
};

export type UpdateInboxThreadAttentionParams =
  | {
      readonly done?: boolean | undefined;
      /** Track whether you are waiting on a reply (`waiting_on_them`). Requires at least one outbound message in the thread. */
      readonly track_reply?: boolean | undefined;
      readonly follow_up_at?: string | null | undefined;
      readonly expected_version: number;
      readonly assigned_member_id?: never;
    }
  | {
      /** Assign the conversation to a member with access to the mailbox, or `null` to unassign. Sent alone, without a version. */
      readonly assigned_member_id: string | null;
      readonly done?: never;
      readonly track_reply?: never;
      readonly follow_up_at?: never;
      readonly expected_version?: never;
    };

export type DownloadInboxAttachmentParams = {
  readonly blob_id: string;
  /** Required when API-agent security hold is enabled. */
  readonly message_id?: string | undefined;
  readonly name?: string | undefined;
};

export type ReadInboxAttachmentTextParams = {
  readonly blob_id: string;
  /** Required when API-agent security hold is on unless the key has messages:review. */
  readonly message_id?: string | undefined;
};

export type InboxAttachmentTextFormat = "pdf" | "docx" | "xlsx" | "pptx" | "text";

export type InboxAttachmentText = {
  readonly object: "inbox_attachment_text";
  readonly mailbox_id: string;
  readonly message_id: string | null;
  readonly blob_id: string;
  /** Shipmail detects the format from the file contents. */
  readonly format: InboxAttachmentTextFormat;
  /** Up to 100,000 characters. Empty for an image-only PDF. */
  readonly text: string;
  /** True if Shipmail stopped at 100,000 characters or 2,000 PDF pages. */
  readonly truncated: boolean;
};

export type ReleaseInboxMessageSecurityParams = {
  readonly decision: "release";
  readonly reason: string;
  readonly expected_content_sha256: string;
};

export type UpdateInboxMessageParams = {
  readonly read?: boolean | undefined;
  readonly starred?: boolean | undefined;
};

export type MoveInboxMessageParams = {
  readonly from_folder_id?: string | undefined;
  readonly target_role?: "inbox" | "archive" | "junk" | "trash" | undefined;
  readonly target_folder_id?: string | undefined;
};

export type UpdateAutoReplyParams = {
  readonly enabled: boolean;
  readonly subject?: string | null | undefined;
  readonly body?: string | null | undefined;
  readonly from_date?: string | null | undefined;
  readonly to_date?: string | null | undefined;
};

export type MailboxDeliveryDestination = {
  readonly id: string;
  readonly address: string;
  readonly display_name: string | null;
  readonly status: "available" | "out_of_office" | "suspended" | "archived" | "unavailable";
  readonly out_of_office_end_at: string | null;
  readonly responsible_member_count: number;
  readonly push_ready_member_count: number;
};

export type MailboxDeliveryRouting = {
  readonly object: "mailbox_delivery_routing";
  readonly mailbox_id: string;
  readonly source_address: string;
  readonly destinations: readonly MailboxDeliveryDestination[];
} & (
  | { readonly mode: "keep" }
  | {
      readonly mode: "fixed";
      readonly destination_mailbox_id: string;
      readonly fallback_mailbox_id: string;
      readonly activation_state: "pending" | "active" | "failed";
      readonly activation_error: string | null;
    }
  | {
      readonly mode: "round_robin";
      readonly destination_mailbox_ids: readonly string[];
      readonly fallback_mailbox_id: string;
      readonly activation_state: "pending" | "active" | "failed";
      readonly activation_error: string | null;
    }
);

export type UpdateMailboxDeliveryRoutingParams =
  | { readonly mode: "keep" }
  | {
      readonly mode: "fixed";
      readonly destination_mailbox_id: string;
      readonly fallback_mailbox_id: string;
    }
  | {
      readonly mode: "round_robin";
      readonly destination_mailbox_ids: readonly string[];
      readonly fallback_mailbox_id: string;
    };

export type UpdateMailboxRulesParams = {
  readonly rules: readonly MailboxRule[];
};
