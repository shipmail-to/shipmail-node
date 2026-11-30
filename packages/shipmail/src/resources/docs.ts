import { ApiResource } from "../resource.js";
import type { MethodOptions } from "../types/common.js";
import type { DocsSearchResponse, SearchDocsParams } from "../types/docs.js";

export class Docs extends ApiResource {
  search(params: SearchDocsParams, options?: MethodOptions): Promise<DocsSearchResponse> {
    return this.client.request<DocsSearchResponse>({
      method: "GET",
      path: "/docs/search",
      query: { q: params.q, limit: params.limit },
      methodOptions: options,
    });
  }
}
