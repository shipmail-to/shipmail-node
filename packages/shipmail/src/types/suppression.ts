import type { PaginationParams } from "./common.js";

// An address-health suppression. `unsubscribe` is only on a newsletter opt-out entry from the list.
export type SuppressionReason = "hard_bounce" | "complaint" | "manual" | "soft_bounce";
export type SuppressionListReason = SuppressionReason | "unsubscribe";

// `all` blocks every send, though email a person writes from a mailbox ignores a `soft_bounce`
// entry. The others come from a complaint and block one kind of email:
// `marketing` newsletters, `transactional` application senders, `mailbox` mail from a mailbox.
export type SuppressionScope = "all" | "marketing" | "transactional" | "mailbox";
// The scopes an entry you add can have.
export type CreateSuppressionScope = "all" | "marketing";

// A bounce, complaint or manual block on the address.
export type Suppression = {
  readonly object: "suppression";
  readonly source: "suppression";
  readonly email_address: string;
  readonly reason: SuppressionReason;
  readonly scope: SuppressionScope;
  // Null when the entry is permanent.
  readonly expires_at: string | null;
  // True while a soft-bounce pause holds automated mail to the address, either the entry itself
  // (reason soft_bounce) or a pause held beside another block. Mail a person writes is never paused.
  readonly paused: boolean;
  // When the pause ends; null when it is permanent or there is none.
  readonly paused_until: string | null;
  readonly created_at: string;
};

// The reader unsubscribed from newsletters. Only resubscribing the subscriber lifts it.
export type NewsletterOptOutSuppression = {
  readonly object: "suppression";
  readonly source: "newsletter_optout";
  readonly email_address: string;
  readonly reason: "unsubscribe";
  readonly scope: "marketing";
  readonly expires_at: null;
  readonly paused: false;
  readonly paused_until: null;
  readonly created_at: string;
  // The issue the reader unsubscribed from, when known.
  readonly newsletter_id: string | null;
  // True when the opt-out came from a test send.
  readonly test_send: boolean;
};

// One entry of GET /suppressions: newest first across both sources.
export type SuppressionEntry = Suppression | NewsletterOptOutSuppression;

export type ListSuppressionsParams = PaginationParams & {
  readonly scope?: SuppressionScope | undefined;
  readonly reason?: SuppressionListReason | undefined;
  // One exact address. A key limited to some mailboxes, domains or audiences must pass it.
  readonly email?: string | undefined;
};

export type CreateSuppressionParams = {
  readonly email: string;
  // Defaults to `all`.
  readonly scope?: CreateSuppressionScope;
};

// Returned by DELETE /suppressions/{email} when the suppression was removed but a newsletter
// opt-out still blocks newsletters to the address.
export type SuppressionRemoval = {
  readonly object: "suppression_removal";
  readonly email_address: string;
  readonly removed: true;
  readonly newsletter_optout_remains: true;
  readonly message: string;
};

export type RemoveSuppressionsBatchParams = {
  // 1 to 500 addresses. Each is trimmed and lowercased; duplicates are collapsed.
  readonly emails: readonly string[];
};

// `skipped_consent_opt_out`: the address only has a newsletter opt-out, which is never removed.
// `failed`: an unexpected error on that one address; the others still ran, so retry it.
export type SuppressionRemovalOutcome =
  | "removed"
  | "not_found"
  | "skipped_consent_opt_out"
  | "failed";

export type SuppressionRemovalResult = {
  readonly email_address: string;
  readonly outcome: SuppressionRemovalOutcome;
  // True when a newsletter opt-out still blocks newsletters to the address.
  readonly newsletter_optout_remains: boolean;
};

// Returned by POST /suppressions/batch-remove: one result per distinct address, in input order.
export type RemoveSuppressionsBatchResult = {
  readonly results: readonly SuppressionRemovalResult[];
};

export type ResubscribeNewsletterOptOutParams = {
  // Where and how the reader opted in again.
  readonly consent_source: string;
};

// Returned by POST /newsletter-opt-outs/{email}/resubscribe.
export type NewsletterOptOutLift = {
  readonly object: "newsletter_opt_out_lift";
  readonly email_address: string;
  readonly consent_source: string;
  readonly consent_attested_at: string;
  // When the lifted opt-out was recorded.
  readonly opted_out_at: string;
  // The newsletter the reader had unsubscribed from, when known.
  readonly newsletter_id: string | null;
};
