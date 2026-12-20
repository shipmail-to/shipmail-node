import type { AutomationDefinition, NewsletterBlock, SegmentDefinition } from "shipmail";
import { z } from "zod";

const text = z.string();
const strings = z.array(text);
const maybeText = text.nullish();
const number = z.number();
const flag = z.boolean().optional();
export const automationSchema = z.looseObject({
  trigger: z.discriminatedUnion("type", [
    z.looseObject({ type: z.literal("email_received"), mailbox_ids: strings }),
    z.looseObject({ type: z.literal("manual"), mailbox_ids: strings }),
    z.looseObject({ type: z.literal("scheduled"), cron: text, time_zone: text }),
    z.looseObject({
      type: z.literal("thread_state"),
      mailbox_ids: strings,
      state: z.literal("no_reply_after"),
      duration_minutes: number,
    }),
  ]),
  conditions: z.array(
    z.discriminatedUnion("type", [
      z.looseObject({ type: z.literal("sender_address"), addresses: strings }),
      z.looseObject({ type: z.literal("sender_domain"), domains: strings }),
      z.looseObject({ type: z.literal("subject_contains"), values: strings }),
      z.looseObject({ type: z.literal("has_attachment"), value: z.boolean() }),
      z.looseObject({
        type: z.literal("semantic_positive_match"),
        instruction: text,
        minimum_confidence: number,
      }),
    ]),
  ),
  actions: z.array(
    z.discriminatedUnion("type", [
      z.looseObject({ type: z.literal("create_reply_draft"), instruction: text }),
      z.looseObject({ type: z.literal("reply_to_trigger_sender"), instruction: text }),
      z.looseObject({ type: z.literal("archive_trigger_message") }),
      z.looseObject({
        type: z.literal("move_trigger_message"),
        mailbox_id: text,
        destination_folder_id: text,
      }),
      z.looseObject({ type: z.literal("set_trigger_read_state"), is_read: z.boolean() }),
      z.looseObject({ type: z.literal("set_trigger_star_state"), is_starred: z.boolean() }),
      z.looseObject({
        type: z.literal("generate_mail_report"),
        metric: z.enum(["received", "sent", "unread"]),
        lookback_minutes: number,
      }),
    ]),
  ),
  mode: z.enum(["draft", "send"]),
  scope: z.looseObject({ mailbox_ids: strings, calendar_addresses: strings }),
}) satisfies z.ZodType<AutomationDefinition>;

const segmentRule = z.discriminatedUnion("kind", [
  z.discriminatedUnion("operator", [
    z.looseObject({
      kind: z.literal("merge_field"),
      field: text,
      operator: z.enum(["is_set", "is_not_set"]),
      value: z.literal("").optional(),
    }),
    z.looseObject({
      kind: z.literal("merge_field"),
      field: text,
      operator: z.enum(["equals", "not_equals", "contains", "not_contains"]),
      value: text,
    }),
  ]),
  z.looseObject({
    kind: z.literal("join_date"),
    operator: z.enum(["before", "after", "on_or_before", "on_or_after"]),
    value: text,
  }),
  z.looseObject({
    kind: z.literal("engagement_tier"),
    operator: z.enum(["is", "is_not"]),
    value: z.enum(["engaged", "cooling", "cold", "dormant", "not_enough_data"]),
  }),
  z.looseObject({
    kind: z.literal("last_sign_of_life"),
    operator: z.enum(["within_days", "not_within_days"]),
    value: number,
  }),
  z.looseObject({
    kind: z.literal("issues_received"),
    operator: z.enum(["at_least", "at_most"]),
    value: number,
  }),
]);
export const segmentSchema = z.looseObject({
  match: z.enum(["all", "any"]),
  rules: z.array(segmentRule).min(1),
}) satisfies z.ZodType<SegmentDefinition>;

const align = z.enum(["left", "center", "right"]);
const column = z.looseObject({
  title: maybeText,
  body: text.optional(),
  image_url: maybeText,
  image_alt: maybeText,
  image_fit: z.enum(["natural", "contain", "cover"]).optional(),
  cta_label: maybeText,
  cta_url: maybeText,
});
const visibility = z
  .looseObject({
    channel: z.enum(["all", "email", "web"]).optional(),
    segment_id: maybeText,
    segment_rule: z.enum(["in", "not_in"]).optional(),
  })
  .optional();
const depth = z.literal([2, 3]).optional();
export const blockSchema = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("heading"),
    visibility,
    cover: z.enum(["agentic", "saas", "playful", "developer"]).optional(),
    text,
    level: z.literal([1, 2, 3]).optional(),
  }),
  z.looseObject({ type: z.literal("paragraph"), visibility, body: text }),
  z.looseObject({ type: z.literal("list"), visibility, ordered: flag, items: strings }),
  z.looseObject({
    type: z.literal("callout"),
    visibility,
    title: maybeText,
    body: text,
    variant: z.enum(["accent", "info", "warning", "success", "surface"]).optional(),
  }),
  z.looseObject({
    type: z.literal("button"),
    visibility,
    color_role: z.enum(["accent", "text"]).optional(),
    label: text,
    url: text,
    align: align.optional(),
  }),
  z.looseObject({
    type: z.literal("image"),
    visibility,
    url: text,
    alt: text,
    align: align.optional(),
    link_url: maybeText,
    caption: maybeText,
    caption_url: maybeText,
    width_percent: number.optional(),
    crop: z
      .looseObject({ original_url: text, x: number, y: number, width: number, height: number })
      .optional(),
  }),
  z.looseObject({
    type: z.literal("video"),
    visibility,
    video_url: text,
    thumbnail_url: text,
    label: text,
  }),
  z.looseObject({
    type: z.literal("columns"),
    visibility,
    ratio: z.enum(["50-50", "33-67", "67-33"]).optional(),
    left: column,
    right: column,
  }),
  z.looseObject({
    type: z.literal("link_card"),
    visibility,
    url: text,
    title: maybeText,
    description: maybeText,
    image_url: maybeText,
    alt: maybeText,
    layout: z.enum(["large", "compact", "text"]).optional(),
  }),
  z.looseObject({
    type: z.literal("product"),
    visibility,
    image_url: text,
    alt: text,
    name: text,
    label: text,
    url: text,
    description: maybeText,
    price: maybeText,
    original_price: maybeText,
    image_position: z.enum(["left", "above"]).optional(),
  }),
  z.looseObject({
    type: z.literal("gallery"),
    visibility,
    images: z.array(
      z.looseObject({ image_url: text, alt: text, caption: maybeText, url: maybeText }),
    ),
    columns: depth,
    mobile_columns: z.literal([1, 2]).optional(),
  }),
  z.looseObject({
    type: z.literal("table"),
    visibility,
    headers: strings,
    rows: z.array(strings),
    caption: maybeText,
    align: z.array(align).optional(),
    row_headers: flag,
    mobile: z.enum(["stack", "grid"]).optional(),
  }),
  z.looseObject({
    type: z.literal("table_of_contents"),
    visibility,
    title: maybeText,
    depth,
    numbered: flag,
    linked: flag,
  }),
  z.looseObject({
    type: z.literal("link_list"),
    visibility,
    title: maybeText,
    items: z.array(z.looseObject({ label: text, url: text, description: maybeText })),
  }),
  z.looseObject({ type: z.literal("quote"), visibility, body: text, cite: maybeText }),
  z.looseObject({ type: z.literal("divider"), visibility }),
  z.looseObject({ type: z.literal("spacer"), visibility, height: number.optional() }),
  z.looseObject({ type: z.literal("code"), visibility, code: text }),
  z.looseObject({ type: z.literal("event"), visibility, event_id: text }),
  z.looseObject({
    type: z.literal("poll"),
    visibility,
    question: text,
    answers: strings,
    allow_comments: flag,
    show_results: flag,
  }),
  z.looseObject({ type: z.literal("custom_html"), visibility, html: text }),
]) satisfies z.ZodType<NewsletterBlock>;
