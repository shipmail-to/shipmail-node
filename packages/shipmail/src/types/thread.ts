import type { PaginationParams } from "./common.js";
import type { AttentionFilters, InboxThreadAttentionState } from "./mailbox.js";
import type { Message, ReplyToMessageParams } from "./message.js";

export type Thread = {
  readonly object: "thread";
  readonly id: string;
  /** Stable Shipmail conversation identifier. Store this instead of `id`. */
  readonly conversation_id: string;
  readonly mailbox_id: string;
  readonly subject: string | null;
  readonly message_count: number;
  readonly latest_message: Message;
  readonly attention_state: InboxThreadAttentionState;
  /**
   * When the conversation entered `attention_state`: for `waiting_on_them`, when your tracked
   * message went out; for `follow_up_due`, the follow-up date. `null` when not known.
   */
  readonly attention_since: string | null;
  readonly created_at: string;
  readonly updated_at: string;
};

/**
 * `mailbox_id` is required unless `batch_id` is given. With `batch_id` alone the list spans every
 * mailbox the API key may read.
 */
export type ListThreadsParams = PaginationParams &
  AttentionFilters &
  (
    | { readonly mailbox_id: string; readonly batch_id?: string | undefined }
    | {
        readonly mailbox_id?: string | undefined;
        /** Conversations that contain a message of this `POST /messages/batch` request. */
        readonly batch_id: string;
      }
  );

export type GetThreadParams = PaginationParams & {
  readonly mailbox_id: string;
};

export type ReplyToThreadParams = ReplyToMessageParams & {
  readonly mailbox_id: string;
};
