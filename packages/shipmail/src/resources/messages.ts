import { Page } from "../pagination.js";
import { ApiResource } from "../resource.js";
import type { MethodOptions, PaginatedResponse } from "../types/common.js";
import type {
  CalendarInvitationResponseResult,
  HeldMessage,
  ListMessageAnalyticsParams,
  ListMessagesParams,
  Message,
  MessageAnalyticsPage,
  MessageBatch,
  ReplyToMessageParams,
  RespondToInvitationParams,
  SendMessageBatchParams,
  SendMessageParams,
} from "../types/message.js";

export class Messages extends ApiResource {
  /**
   * Sends an email. When the API key holds email to outside addresses for review and a recipient
   * is outside the organization's own domains, the email is saved as a draft instead and a
   * `HeldMessage` is returned: nothing was sent. Check with `isHeldMessage`.
   */
  send(params: SendMessageParams, options?: MethodOptions): Promise<Message | HeldMessage> {
    return this.client.request<Message | HeldMessage>({
      method: "POST",
      path: "/messages",
      body: params,
      methodOptions: options,
    });
  }

  /**
   * Sends up to 50 messages in one request. Each item is a `send` body and gets its own result,
   * in request order: a `Message`, a `HeldMessage`, or a `MessageBatchItemError` (check with
   * `isHeldMessage` and `isMessageBatchItemError`). A refused item does not stop the others.
   * Retrying with the same `idempotencyKey` keeps the `batch_id` and never sends an item twice.
   */
  sendBatch(params: SendMessageBatchParams, options?: MethodOptions): Promise<MessageBatch> {
    return this.client.request<MessageBatch>({
      method: "POST",
      path: "/messages/batch",
      body: params,
      methodOptions: options,
    });
  }

  list(params: ListMessagesParams, options?: MethodOptions): Promise<PaginatedResponse<Message>> {
    return this.client.request<PaginatedResponse<Message>>({
      method: "GET",
      path: "/messages",
      query: {
        mailbox_id: params.mailbox_id,
        client_reference: params.client_reference,
        batch_id: params.batch_id,
        cursor: params.cursor,
        limit: params.limit,
      },
      methodOptions: options,
    });
  }

  listAutoPaginating(params: Omit<ListMessagesParams, "cursor">): Page<Message> {
    return new Page<Message>(this.client, "/messages", {
      mailbox_id: params.mailbox_id,
      client_reference: params.client_reference,
      batch_id: params.batch_id,
      limit: params.limit,
    });
  }

  listAnalytics(
    params: ListMessageAnalyticsParams = {},
    options?: MethodOptions,
  ): Promise<MessageAnalyticsPage> {
    return this.client.request<MessageAnalyticsPage>({
      method: "GET",
      path: "/messages/analytics",
      query: {
        updated_after: params.updated_after,
        updated_before: params.updated_before,
        cursor: params.cursor,
        limit: params.limit,
      },
      methodOptions: options,
    });
  }

  get(id: string, options?: MethodOptions): Promise<Message> {
    return this.client.request<Message>({
      method: "GET",
      path: `/messages/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }

  /** Replies to a message. May return a `HeldMessage` instead of sending, as `send` does. */
  reply(
    id: string,
    params: ReplyToMessageParams,
    options?: MethodOptions,
  ): Promise<Message | HeldMessage> {
    return this.client.request<Message | HeldMessage>({
      method: "POST",
      path: `/messages/${encodeURIComponent(id)}/reply`,
      body: params,
      methodOptions: options,
    });
  }

  /** Accepts, tentatively accepts or declines the calendar invitation a received message carries. */
  respondToInvitation(
    id: string,
    params: RespondToInvitationParams,
    options?: MethodOptions,
  ): Promise<CalendarInvitationResponseResult> {
    return this.client.request<CalendarInvitationResponseResult>({
      method: "POST",
      path: `/messages/${encodeURIComponent(id)}/invitation`,
      body: params,
      methodOptions: options,
    });
  }
}
