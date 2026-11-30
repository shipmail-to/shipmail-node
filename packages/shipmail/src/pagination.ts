import type { QueryParams, ShipmailClient } from "./client.js";
import type { PaginatedResponse } from "./types/common.js";

export class Page<T> implements AsyncIterable<T> {
  private readonly client: ShipmailClient;
  private readonly path: string;
  private readonly query: QueryParams;

  constructor(client: ShipmailClient, path: string, query: QueryParams) {
    this.client = client;
    this.path = path;
    this.query = query;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    let query = this.query;

    while (true) {
      const response = await this.client.request<PaginatedResponse<T>>({
        method: "GET",
        path: this.path,
        query,
      });

      for (const item of response.data) {
        yield item;
      }

      const cursor = response.pagination.next_cursor;
      if (!response.pagination.has_more || !cursor || cursor === query["cursor"]) break;
      query = { ...this.query, cursor };
    }
  }
}
