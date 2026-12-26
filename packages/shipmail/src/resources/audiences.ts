import type { ShipmailClient } from "../client.js";
import { Page } from "../pagination.js";
import { ApiResource } from "../resource.js";
import type {
  AddSubscriberParams,
  AddSubscribersBatchParams,
  AddSubscribersBatchResult,
  Audience,
  AudienceFeed,
  ConfirmationResend,
  CreateAudienceParams,
  ListAudiencesParams,
  ListSubscribersParams,
  ResendSubscriberConfirmationParams,
  ResubscribeSubscriberParams,
  Subscriber,
  SubscriberResult,
  UnsubscribeSubscriberParams,
  UpdateAudienceFeedParams,
  UpdateAudienceParams,
  UpdateSubscriberParams,
} from "../types/audience.js";
import type { MethodOptions, PaginatedResponse } from "../types/common.js";
import type {
  NewsletterDesign,
  NewsletterDesignState,
  PublishAudienceDesignBody,
} from "../types/newsletter-design.js";
import type {
  CreateNewsletterAuthorParams,
  ListNewsletterAuthorsResponse,
  NewsletterAuthor,
  NewsletterDesignPreview,
  NewsletterWebsite,
  NewsletterWebsitePreview,
  PreviewAudienceDesignParams,
  PreviewNewsletterWebsiteParams,
  UpdateNewsletterAuthorParams,
  UpdateNewsletterWebsiteParams,
} from "../types/newsletter-website.js";
import type {
  CreateSegmentParams,
  ListSegmentsResponse,
  Segment,
  UpdateSegmentParams,
} from "../types/segment.js";
import type {
  CreateWelcomeStepParams,
  DeletedWelcomeStep,
  UpdateWelcomeSequenceParams,
  UpdateWelcomeStepParams,
  WelcomeSequence,
  WelcomeStep,
} from "../types/welcome-sequence.js";

function base(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/subscribers`;
}

function feedBase(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/feed`;
}

class AudienceFeeds extends ApiResource {
  get(audienceId: string, options?: MethodOptions): Promise<AudienceFeed> {
    return this.client.request<AudienceFeed>({
      method: "GET",
      path: feedBase(audienceId),
      methodOptions: options,
    });
  }

  update(
    audienceId: string,
    params: UpdateAudienceFeedParams,
    options?: MethodOptions,
  ): Promise<AudienceFeed> {
    return this.client.request<AudienceFeed>({
      method: "PATCH",
      path: feedBase(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  rotate(audienceId: string, options?: MethodOptions): Promise<AudienceFeed> {
    return this.client.request<AudienceFeed>({
      method: "POST",
      path: `${feedBase(audienceId)}/rotate`,
      methodOptions: options,
    });
  }

  revoke(audienceId: string, options?: MethodOptions): Promise<AudienceFeed> {
    return this.client.request<AudienceFeed>({
      method: "POST",
      path: `${feedBase(audienceId)}/revoke`,
      methodOptions: options,
    });
  }
}

function websiteBase(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/website`;
}

class AudienceWebsites extends ApiResource {
  get(audienceId: string, options?: MethodOptions): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "GET",
      path: websiteBase(audienceId),
      methodOptions: options,
    });
  }

  /** Changes only the fields sent. Readers of a published website see the change at once. */
  update(
    audienceId: string,
    params: UpdateNewsletterWebsiteParams,
    options?: MethodOptions,
  ): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "PATCH",
      path: websiteBase(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  /** Shows a change on a page that opens for 1 hour, and saves nothing. */
  preview(
    audienceId: string,
    params?: PreviewNewsletterWebsiteParams,
    options?: MethodOptions,
  ): Promise<NewsletterWebsitePreview> {
    return this.client.request<NewsletterWebsitePreview>({
      method: "POST",
      path: `${websiteBase(audienceId)}/preview`,
      body: params ?? {},
      methodOptions: options,
    });
  }

  publish(audienceId: string, options?: MethodOptions): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "POST",
      path: `${websiteBase(audienceId)}/publish`,
      methodOptions: options,
    });
  }

  unpublish(audienceId: string, options?: MethodOptions): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "POST",
      path: `${websiteBase(audienceId)}/unpublish`,
      methodOptions: options,
    });
  }

  /** Serves the website on your own domain. The result lists the DNS records to add. */
  setDomain(
    audienceId: string,
    params: { readonly hostname: string },
    options?: MethodOptions,
  ): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "PUT",
      path: `${websiteBase(audienceId)}/domain`,
      body: params,
      methodOptions: options,
    });
  }

  removeDomain(audienceId: string, options?: MethodOptions): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "DELETE",
      path: `${websiteBase(audienceId)}/domain`,
      methodOptions: options,
    });
  }

  /** Looks up the DNS records now. */
  checkDomain(audienceId: string, options?: MethodOptions): Promise<NewsletterWebsite> {
    return this.client.request<NewsletterWebsite>({
      method: "POST",
      path: `${websiteBase(audienceId)}/domain/check`,
      methodOptions: options,
    });
  }
}

function authorsBase(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/authors`;
}

class AudienceAuthors extends ApiResource {
  list(audienceId: string, options?: MethodOptions): Promise<ListNewsletterAuthorsResponse> {
    return this.client.request<ListNewsletterAuthorsResponse>({
      method: "GET",
      path: authorsBase(audienceId),
      methodOptions: options,
    });
  }

  create(
    audienceId: string,
    params: CreateNewsletterAuthorParams,
    options?: MethodOptions,
  ): Promise<NewsletterAuthor> {
    return this.client.request<NewsletterAuthor>({
      method: "POST",
      path: authorsBase(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  update(
    audienceId: string,
    authorId: string,
    params: UpdateNewsletterAuthorParams,
    options?: MethodOptions,
  ): Promise<NewsletterAuthor> {
    return this.client.request<NewsletterAuthor>({
      method: "PATCH",
      path: `${authorsBase(audienceId)}/${encodeURIComponent(authorId)}`,
      body: params,
      methodOptions: options,
    });
  }

  delete(audienceId: string, authorId: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `${authorsBase(audienceId)}/${encodeURIComponent(authorId)}`,
      methodOptions: options,
    });
  }
}

function welcomeBase(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/welcome-sequence`;
}

class WelcomeSequences extends ApiResource {
  get(audienceId: string, options?: MethodOptions): Promise<WelcomeSequence> {
    return this.client.request<WelcomeSequence>({
      method: "GET",
      path: welcomeBase(audienceId),
      methodOptions: options,
    });
  }

  update(
    audienceId: string,
    params: UpdateWelcomeSequenceParams,
    options?: MethodOptions,
  ): Promise<WelcomeSequence> {
    return this.client.request<WelcomeSequence>({
      method: "PATCH",
      path: welcomeBase(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  /** @deprecated Use the newsletterFlows resource. */
  createStep(
    audienceId: string,
    params: CreateWelcomeStepParams,
    options?: MethodOptions,
  ): Promise<WelcomeStep> {
    return this.client.request<WelcomeStep>({
      method: "POST",
      path: `${welcomeBase(audienceId)}/steps`,
      body: params,
      methodOptions: options,
    });
  }

  /** @deprecated Use the newsletterFlows resource. */
  updateStep(
    audienceId: string,
    stepId: string,
    params: UpdateWelcomeStepParams,
    options?: MethodOptions,
  ): Promise<WelcomeStep> {
    return this.client.request<WelcomeStep>({
      method: "PATCH",
      path: `${welcomeBase(audienceId)}/steps/${encodeURIComponent(stepId)}`,
      body: params,
      methodOptions: options,
    });
  }

  /** @deprecated Use the newsletterFlows resource. */
  deleteStep(
    audienceId: string,
    stepId: string,
    options?: MethodOptions,
  ): Promise<DeletedWelcomeStep> {
    return this.client.request<DeletedWelcomeStep>({
      method: "DELETE",
      path: `${welcomeBase(audienceId)}/steps/${encodeURIComponent(stepId)}`,
      methodOptions: options,
    });
  }
}

function segmentsBase(audienceId: string): string {
  return `/audiences/${encodeURIComponent(audienceId)}/segments`;
}

class Segments extends ApiResource {
  list(audienceId: string, options?: MethodOptions): Promise<ListSegmentsResponse> {
    return this.client.request<ListSegmentsResponse>({
      method: "GET",
      path: segmentsBase(audienceId),
      methodOptions: options,
    });
  }

  create(
    audienceId: string,
    params: CreateSegmentParams,
    options?: MethodOptions,
  ): Promise<Segment> {
    return this.client.request<Segment>({
      method: "POST",
      path: segmentsBase(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  get(audienceId: string, segmentId: string, options?: MethodOptions): Promise<Segment> {
    return this.client.request<Segment>({
      method: "GET",
      path: `${segmentsBase(audienceId)}/${encodeURIComponent(segmentId)}`,
      methodOptions: options,
    });
  }

  update(
    audienceId: string,
    segmentId: string,
    params: UpdateSegmentParams,
    options?: MethodOptions,
  ): Promise<Segment> {
    return this.client.request<Segment>({
      method: "PATCH",
      path: `${segmentsBase(audienceId)}/${encodeURIComponent(segmentId)}`,
      body: params,
      methodOptions: options,
    });
  }

  delete(audienceId: string, segmentId: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `${segmentsBase(audienceId)}/${encodeURIComponent(segmentId)}`,
      methodOptions: options,
    });
  }
}

class Subscribers extends ApiResource {
  add(
    audienceId: string,
    params: AddSubscriberParams,
    options?: MethodOptions,
  ): Promise<SubscriberResult> {
    return this.client.request<SubscriberResult>({
      method: "POST",
      path: base(audienceId),
      body: params,
      methodOptions: options,
    });
  }

  addBatch(
    audienceId: string,
    params: AddSubscribersBatchParams,
    options?: MethodOptions,
  ): Promise<AddSubscribersBatchResult> {
    return this.client.request<AddSubscribersBatchResult>({
      method: "POST",
      path: `${base(audienceId)}/batch`,
      body: params,
      methodOptions: options,
    });
  }

  list(
    audienceId: string,
    params?: ListSubscribersParams,
    options?: MethodOptions,
  ): Promise<PaginatedResponse<Subscriber>> {
    return this.client.request<PaginatedResponse<Subscriber>>({
      method: "GET",
      path: base(audienceId),
      query: {
        cursor: params?.cursor,
        limit: params?.limit,
        status: params?.status,
        email: params?.email,
      },
      methodOptions: options,
    });
  }

  listAutoPaginating(
    audienceId: string,
    params?: Omit<ListSubscribersParams, "cursor">,
  ): Page<Subscriber> {
    return new Page<Subscriber>(this.client, base(audienceId), {
      limit: params?.limit,
      status: params?.status,
      email: params?.email,
    });
  }

  get(audienceId: string, subscriberId: string, options?: MethodOptions): Promise<Subscriber> {
    return this.client.request<Subscriber>({
      method: "GET",
      path: `${base(audienceId)}/${encodeURIComponent(subscriberId)}`,
      methodOptions: options,
    });
  }

  getByEmail(audienceId: string, email: string, options?: MethodOptions): Promise<Subscriber> {
    return this.client.request<Subscriber>({
      method: "GET",
      path: `${base(audienceId)}/by-email/${encodeURIComponent(email)}`,
      methodOptions: options,
    });
  }

  update(
    audienceId: string,
    subscriberId: string,
    params: UpdateSubscriberParams,
    options?: MethodOptions,
  ): Promise<Subscriber> {
    return this.client.request<Subscriber>({
      method: "PATCH",
      path: `${base(audienceId)}/${encodeURIComponent(subscriberId)}`,
      body: params,
      methodOptions: options,
    });
  }

  unsubscribe(
    audienceId: string,
    subscriberId: string,
    params?: UnsubscribeSubscriberParams,
    options?: MethodOptions,
  ): Promise<Subscriber> {
    return this.client.request<Subscriber>({
      method: "POST",
      path: `${base(audienceId)}/${encodeURIComponent(subscriberId)}/unsubscribe`,
      body: params,
      methodOptions: options,
    });
  }

  resubscribe(
    audienceId: string,
    subscriberId: string,
    params: ResubscribeSubscriberParams,
    options?: MethodOptions,
  ): Promise<Subscriber> {
    return this.client.request<Subscriber>({
      method: "POST",
      path: `${base(audienceId)}/${encodeURIComponent(subscriberId)}/resubscribe`,
      body: params,
      methodOptions: options,
    });
  }

  resendConfirmation(
    audienceId: string,
    params?: ResendSubscriberConfirmationParams,
    options?: MethodOptions,
  ): Promise<ConfirmationResend> {
    return this.client.request<ConfirmationResend>({
      method: "POST",
      path: `${base(audienceId)}/resend-confirmation`,
      body: params ?? {},
      methodOptions: options,
    });
  }

  remove(audienceId: string, subscriberId: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `${base(audienceId)}/${encodeURIComponent(subscriberId)}`,
      methodOptions: options,
    });
  }
}

export class Audiences extends ApiResource {
  readonly authors: AudienceAuthors;
  readonly feeds: AudienceFeeds;
  readonly segments: Segments;
  readonly subscribers: Subscribers;
  readonly website: AudienceWebsites;
  readonly welcomeSequence: WelcomeSequences;

  constructor(client: ShipmailClient) {
    super(client);
    this.authors = new AudienceAuthors(client);
    this.feeds = new AudienceFeeds(client);
    this.segments = new Segments(client);
    this.subscribers = new Subscribers(client);
    this.website = new AudienceWebsites(client);
    this.welcomeSequence = new WelcomeSequences(client);
  }

  create(params: CreateAudienceParams, options?: MethodOptions): Promise<Audience> {
    return this.client.request<Audience>({
      method: "POST",
      path: "/audiences",
      body: params,
      methodOptions: options,
    });
  }

  list(
    params?: ListAudiencesParams,
    options?: MethodOptions,
  ): Promise<PaginatedResponse<Audience>> {
    return this.client.request<PaginatedResponse<Audience>>({
      method: "GET",
      path: "/audiences",
      query: { cursor: params?.cursor, limit: params?.limit },
      methodOptions: options,
    });
  }

  listAutoPaginating(params?: Omit<ListAudiencesParams, "cursor">): Page<Audience> {
    return new Page<Audience>(this.client, "/audiences", { limit: params?.limit });
  }

  getDesign(id: string, options?: MethodOptions): Promise<NewsletterDesignState> {
    return this.client.request<NewsletterDesignState>({
      method: "GET",
      path: `/audiences/${encodeURIComponent(id)}/design`,
      methodOptions: options,
    });
  }

  updateDesign(
    id: string,
    design: NewsletterDesign,
    options?: MethodOptions,
  ): Promise<NewsletterDesignState> {
    return this.client.request<NewsletterDesignState>({
      method: "PUT",
      path: `/audiences/${encodeURIComponent(id)}/design`,
      body: design,
      methodOptions: options,
    });
  }

  publishDesign(
    id: string,
    expectedDraft: NewsletterDesign,
    options?: MethodOptions,
  ): Promise<NewsletterDesignState> {
    return this.client.request<NewsletterDesignState>({
      method: "POST",
      path: `/audiences/${encodeURIComponent(id)}/design/publish`,
      body: { expected_draft: expectedDraft } satisfies PublishAudienceDesignBody,
      methodOptions: options,
    });
  }

  /** Shows a design on a sample email. The design need not be saved. */
  previewDesign(
    id: string,
    params?: PreviewAudienceDesignParams,
    options?: MethodOptions,
  ): Promise<NewsletterDesignPreview> {
    return this.client.request<NewsletterDesignPreview>({
      method: "POST",
      path: `/audiences/${encodeURIComponent(id)}/design/preview`,
      body: params ?? {},
      methodOptions: options,
    });
  }

  get(id: string, options?: MethodOptions): Promise<Audience> {
    return this.client.request<Audience>({
      method: "GET",
      path: `/audiences/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }

  update(id: string, params: UpdateAudienceParams, options?: MethodOptions): Promise<Audience> {
    return this.client.request<Audience>({
      method: "PATCH",
      path: `/audiences/${encodeURIComponent(id)}`,
      body: params,
      methodOptions: options,
    });
  }

  delete(id: string, options?: MethodOptions): Promise<void> {
    return this.client.request<void>({
      method: "DELETE",
      path: `/audiences/${encodeURIComponent(id)}`,
      methodOptions: options,
    });
  }
}
