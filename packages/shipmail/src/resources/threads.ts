import { Page } from "../pagination.js";
import { ApiResource } from "../resource.js";
import type { MethodOptions, PaginatedResponse } from "../types/common.js";
import type { HeldMessage, Message } from "../types/message.js";
import type {
  GetThreadParams,
  ListThreadsParams,
  ReplyToThreadParams,
  Thread,
} from "../types/thread.js";

function threadListQuery(params: Omit<ListThreadsParams, "cursor">) {
  return {
    mailbox_id: params.mailbox_id,
    attention_state: params.attention_state,
    after: params.after,
    before: params.before,
    batch_id: params.batch_id,
    limit: params.limit,
  };
}

export class Threads extends ApiResource {
  list(params: ListThreadsParams, options?: MethodOptions): Promise<PaginatedResponse<Thread>> {
    return this.client.request<PaginatedResponse<Thread>>({
      method: "GET",
      path: "/threads",
      query: { ...threadListQuery(params), cursor: params.cursor },
      methodOptions: options,
    });
  }

  listAutoPaginating(params: Omit<ListThreadsParams, "cursor">): Page<Thread> {
    return new Page<Thread>(this.client, "/threads", threadListQuery(params));
  }

  get(
    id: string,
    params: GetThreadParams,
    options?: MethodOptions,
  ): Promise<PaginatedResponse<Message>> {
    return this.client.request<PaginatedResponse<Message>>({
      method: "GET",
      path: `/threads/${encodeURIComponent(id)}`,
      query: {
        mailbox_id: params.mailbox_id,
        cursor: params.cursor,
        limit: params.limit,
      },
      methodOptions: options,
    });
  }

  /**
   * Replies in a thread. When the API key holds email to outside addresses for review and a
   * recipient is outside the organization's own domains, the reply is saved as a draft and a
   * `HeldMessage` is returned: nothing was sent. Check with `isHeldMessage`.
   */
  reply(
    id: string,
    params: ReplyToThreadParams,
    options?: MethodOptions,
  ): Promise<Message | HeldMessage> {
    return this.client.request<Message | HeldMessage>({
      method: "POST",
      path: `/threads/${encodeURIComponent(id)}/reply`,
      body: params,
      methodOptions: options,
    });
  }
}
