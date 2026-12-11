import type { NewsletterBlock, NewsletterStylingMode } from "./newsletter.js";
import type { SegmentRule } from "./segment.js";

export type NewsletterFlowStatus = "on" | "off";
export type NewsletterFlowTemplate = "empty" | "welcome_series" | "lead_magnet";
export type NewsletterFlowRunState = "waiting" | "sending" | "finished" | "stopped";
export type NewsletterFlowStopReason = "not_eligible" | "flow_deleted" | "stopped_by_api";
export type NewsletterFlowStartStatus =
  | "started"
  | "already_ran"
  | "not_eligible"
  | "not_found"
  | "refused_by_key";
export type NewsletterFlowEventKind =
  | "entered"
  | "sent"
  | "skipped"
  | "yes"
  | "no"
  | "finished"
  | "stopped";

export type NewsletterFlowHrefMatch = {
  readonly match: "exact" | "prefix";
  readonly value: string;
};

export type NewsletterFlowTrigger =
  // source: only readers who sign up with this source start the flow. Absent or null: every signup.
  | { readonly kind: "subscribed"; readonly source?: string | null | undefined }
  | { readonly kind: "api" }
  | {
      readonly kind: "link_clicked";
      readonly newsletterId: string | null;
      readonly href: NewsletterFlowHrefMatch;
    };

export type NewsletterFlowCondition =
  | {
      readonly kind: "clicked";
      /** An email step above the condition, or null for any email of the flow, removed ones included. */
      readonly stepId: string | null;
      readonly href?: NewsletterFlowHrefMatch | undefined;
    }
  | {
      readonly kind: "opened";
      /** An email step above the condition, or null for any email of the flow, removed ones included. */
      readonly stepId: string | null;
    }
  | { readonly kind: "in_segment"; readonly segmentId: string }
  | { readonly kind: "rule"; readonly rule: SegmentRule };

export type NewsletterFlowStep =
  | { readonly kind: "email"; readonly newsletterId: string; readonly next: string | null }
  | {
      readonly kind: "wait";
      readonly minutes: number;
      /** Counts from when the reader reaches the wait (`arrival`, the default) or from their last email of the flow. */
      readonly from?: "arrival" | "last_email" | undefined;
      readonly next: string | null;
    }
  | {
      readonly kind: "condition";
      readonly condition: NewsletterFlowCondition;
      readonly yes: string | null;
      readonly no: string | null;
      /** Where both paths continue once they run out. Defaults to null. */
      readonly then?: string | null | undefined;
    }
  | {
      readonly kind: "set_field";
      /** The key of a custom field in the flow's audience. */
      readonly key: string;
      /** A single-line value of up to 500 characters, or null to clear the field. */
      readonly value: string | null;
      readonly next: string | null;
    }
  /** Ends the run on its path. */
  | { readonly kind: "exit" };

export type NewsletterFlowGraph = {
  readonly trigger: NewsletterFlowTrigger;
  readonly first: string | null;
  readonly steps: Readonly<Record<string, NewsletterFlowStep>>;
};

export type NewsletterFlow = {
  readonly id: string;
  readonly object: "newsletter_flow";
  readonly audience_id: string;
  readonly name: string;
  readonly status: NewsletterFlowStatus;
  readonly current_version_id: string | null;
  readonly paused_at: string | null;
  readonly pause_reason: string | null;
  readonly created_at: string;
};

export type NewsletterFlowVersion = {
  readonly id: string;
  readonly number: number;
  readonly graph: NewsletterFlowGraph;
  readonly revision: number;
  readonly published_at: string | null;
  readonly updated_at: string;
};

export type NewsletterFlowDetail = NewsletterFlow & {
  readonly current: NewsletterFlowVersion | null;
  readonly draft: NewsletterFlowVersion | null;
  readonly email_updated_at: Readonly<Record<string, string>>;
};

export type NewsletterFlowEmail = {
  readonly newsletter_id: string;
  readonly updated_at: string;
};

export type NewsletterFlowRun = {
  readonly id: string;
  readonly version_id: string;
  readonly subscriber_id: string;
  readonly email_address: string | null;
  readonly step_id: string | null;
  readonly state: NewsletterFlowRunState;
  readonly due_at: string;
  readonly started_at: string;
  readonly finished_at: string | null;
  readonly stop_reason: NewsletterFlowStopReason | null;
};

export type NewsletterFlowStepEventCount = {
  readonly step_id: string | null;
  readonly kind: NewsletterFlowEventKind;
  readonly count: number;
};

export type NewsletterFlowActiveStepCount = {
  readonly version_id: string;
  readonly step_id: string | null;
  readonly count: number;
};

export type NewsletterFlowStats = {
  readonly version_id: string;
  readonly events: readonly NewsletterFlowStepEventCount[];
  readonly active: readonly NewsletterFlowActiveStepCount[];
};

export type NewsletterFlowStartResult = {
  readonly subscriber_id: string;
  readonly status: NewsletterFlowStartStatus;
};

export type ListNewsletterFlowsResponse = { readonly data: readonly NewsletterFlow[] };
export type ListNewsletterFlowRunsResponse = { readonly data: readonly NewsletterFlowRun[] };
export type StartNewsletterFlowRunsResponse = {
  readonly data: readonly NewsletterFlowStartResult[];
};
export type PublishNewsletterFlowResponse = {
  readonly version: NewsletterFlowVersion;
  readonly moved_runs: number;
};

export type ListNewsletterFlowsParams = { readonly audience_id?: string | undefined };
export type CreateNewsletterFlowParams = {
  readonly audience_id: string;
  readonly name: string;
  readonly template?: NewsletterFlowTemplate | undefined;
};
export type UpdateNewsletterFlowParams = {
  readonly name?: string | undefined;
  readonly status?: NewsletterFlowStatus | undefined;
};
export type SaveNewsletterFlowDraftParams = {
  readonly revision: number;
  readonly graph: NewsletterFlowGraph;
};
export type PublishNewsletterFlowParams = {
  readonly revision: number;
  readonly email_updated_at?: Readonly<Record<string, string>> | undefined;
  /** Moving runs can return `conversion_in_progress` while legacy readers await conversion. */
  readonly move_runs?: boolean | undefined;
};
export type SaveNewsletterFlowEmailParams = {
  readonly subject?: string | undefined;
  readonly preview_text?: string | null | undefined;
  readonly blocks?: readonly NewsletterBlock[] | undefined;
  readonly content_markdown?: string | undefined;
  readonly sender_identity_id?: string | undefined;
  readonly track_engagement?: boolean | undefined;
  readonly add_utm_tags?: boolean | undefined;
  readonly styling_mode?: NewsletterStylingMode | undefined;
};
export type GetNewsletterFlowStatsParams = { readonly version_id?: string | undefined };
export type ListNewsletterFlowRunsParams = {
  readonly state?: NewsletterFlowRunState | undefined;
  readonly subscriber_id?: string | undefined;
  readonly limit?: number | undefined;
};
export type StartNewsletterFlowRunsParams = { readonly subscriber_ids: readonly string[] };
