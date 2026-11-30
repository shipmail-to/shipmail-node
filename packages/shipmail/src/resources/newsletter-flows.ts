import { ApiResource } from "../resource.js";
import type { MethodOptions } from "../types/common.js";
import type {
  CreateNewsletterFlowParams,
  GetNewsletterFlowStatsParams,
  ListNewsletterFlowRunsParams,
  ListNewsletterFlowRunsResponse,
  ListNewsletterFlowsParams,
  ListNewsletterFlowsResponse,
  NewsletterFlow,
  NewsletterFlowDetail,
  NewsletterFlowEmail,
  NewsletterFlowStats,
  NewsletterFlowVersion,
  PublishNewsletterFlowParams,
  PublishNewsletterFlowResponse,
  SaveNewsletterFlowDraftParams,
  SaveNewsletterFlowEmailParams,
  StartNewsletterFlowRunsParams,
  StartNewsletterFlowRunsResponse,
  UpdateNewsletterFlowParams,
} from "../types/newsletter-flow.js";

const base = "/newsletter-flows";

function flowPath(id: string): string {
  return `${base}/${encodeURIComponent(id)}`;
}

export class NewsletterFlows extends ApiResource {
  list(
    params?: ListNewsletterFlowsParams,
    options?: MethodOptions,
  ): Promise<ListNewsletterFlowsResponse> {
    return this.client.request<ListNewsletterFlowsResponse>({
      method: "GET",
      path: base,
      query: { audience_id: params?.audience_id },
      methodOptions: options,
    });
  }

  create(
    params: CreateNewsletterFlowParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlowDetail> {
    return this.client.request<NewsletterFlowDetail>({
      method: "POST",
      path: base,
      body: params,
      methodOptions: options,
    });
  }

  get(id: string, options?: MethodOptions): Promise<NewsletterFlowDetail> {
    return this.client.request<NewsletterFlowDetail>({
      method: "GET",
      path: flowPath(id),
      methodOptions: options,
    });
  }

  update(
    id: string,
    params: UpdateNewsletterFlowParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlow> {
    return this.client.request<NewsletterFlow>({
      method: "PATCH",
      path: flowPath(id),
      body: params,
      methodOptions: options,
    });
  }

  delete(id: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: flowPath(id),
      methodOptions: options,
    });
  }

  saveDraft(
    id: string,
    params: SaveNewsletterFlowDraftParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlowVersion> {
    return this.client.request<NewsletterFlowVersion>({
      method: "PUT",
      path: `${flowPath(id)}/draft`,
      body: params,
      methodOptions: options,
    });
  }

  publish(
    id: string,
    params: PublishNewsletterFlowParams,
    options?: MethodOptions,
  ): Promise<PublishNewsletterFlowResponse> {
    return this.client.request<PublishNewsletterFlowResponse>({
      method: "POST",
      path: `${flowPath(id)}/publish`,
      body: params,
      methodOptions: options,
    });
  }

  resume(id: string, options?: MethodOptions): Promise<NewsletterFlow> {
    return this.client.request<NewsletterFlow>({
      method: "POST",
      path: `${flowPath(id)}/resume`,
      methodOptions: options,
    });
  }

  createEmail(
    id: string,
    params: SaveNewsletterFlowEmailParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlowEmail> {
    return this.client.request<NewsletterFlowEmail>({
      method: "POST",
      path: `${flowPath(id)}/emails`,
      body: params,
      methodOptions: options,
    });
  }

  updateEmail(
    id: string,
    newsletterId: string,
    params: SaveNewsletterFlowEmailParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlowEmail> {
    return this.client.request<NewsletterFlowEmail>({
      method: "PATCH",
      path: `${flowPath(id)}/emails/${encodeURIComponent(newsletterId)}`,
      body: params,
      methodOptions: options,
    });
  }

  stats(
    id: string,
    params?: GetNewsletterFlowStatsParams,
    options?: MethodOptions,
  ): Promise<NewsletterFlowStats> {
    return this.client.request<NewsletterFlowStats>({
      method: "GET",
      path: `${flowPath(id)}/stats`,
      query: { version_id: params?.version_id },
      methodOptions: options,
    });
  }

  listRuns(
    id: string,
    params?: ListNewsletterFlowRunsParams,
    options?: MethodOptions,
  ): Promise<ListNewsletterFlowRunsResponse> {
    return this.client.request<ListNewsletterFlowRunsResponse>({
      method: "GET",
      path: `${flowPath(id)}/runs`,
      query: { state: params?.state, subscriber_id: params?.subscriber_id, limit: params?.limit },
      methodOptions: options,
    });
  }

  startRuns(
    id: string,
    params: StartNewsletterFlowRunsParams,
    options?: MethodOptions,
  ): Promise<StartNewsletterFlowRunsResponse> {
    return this.client.request<StartNewsletterFlowRunsResponse>({
      method: "POST",
      path: `${flowPath(id)}/runs`,
      body: params,
      methodOptions: options,
    });
  }

  stopRun(id: string, runId: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `${flowPath(id)}/runs/${encodeURIComponent(runId)}`,
      methodOptions: options,
    });
  }
}
