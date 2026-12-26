import type {
  AutomationDefinition,
  NewsletterBlock,
  SegmentDefinition,
  UpdateNewsletterWebsiteParams,
} from "shipmail";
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
const background = z.enum(["surface", "accent", "highlight", "contrast"]).optional();
const sideOrCenter = z.enum(["left", "center"]).optional();
const depth = z.literal([2, 3]).optional();
export const blockSchema = z.discriminatedUnion("type", [
  z.looseObject({
    type: z.literal("heading"),
    visibility,
    background,
    cover: z.enum(["agentic", "saas", "playful", "developer"]).optional(),
    cover_image_url: text.optional(),
    text,
    level: z.literal([1, 2, 3]).optional(),
    size: z.enum(["small", "medium", "large", "xlarge"]).optional(),
    align: align.optional(),
    eyebrow: maybeText,
  }),
  z.looseObject({
    type: z.literal("paragraph"),
    visibility,
    background,
    body: text,
    size: z.enum(["small", "large"]).optional(),
    align: align.optional(),
  }),
  z.looseObject({
    type: z.literal("hero"),
    visibility,
    background,
    eyebrow: maybeText,
    title: text,
    body: maybeText,
    image_url: maybeText,
    alt: maybeText,
    image_position: z.enum(["right", "below"]).optional(),
    align: sideOrCenter,
    button_label: maybeText,
    button_url: maybeText,
  }),
  z.looseObject({
    type: z.literal("stats"),
    visibility,
    background,
    items: z.array(z.looseObject({ value: text, label: text })),
    align: sideOrCenter,
  }),
  z.looseObject({ type: z.literal("list"), visibility, background, ordered: flag, items: strings }),
  z.looseObject({
    type: z.literal("callout"),
    visibility,
    background,
    title: maybeText,
    body: text,
    variant: z.enum(["accent", "info", "warning", "success", "surface"]).optional(),
  }),
  z.looseObject({
    type: z.literal("button"),
    visibility,
    background,
    color_role: z.enum(["accent", "text", "highlight"]).optional(),
    label: text,
    url: text,
    align: align.optional(),
  }),
  z.looseObject({
    type: z.literal("image"),
    visibility,
    background,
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
    background,
    video_url: text,
    thumbnail_url: text,
    label: text,
  }),
  z.looseObject({
    type: z.literal("columns"),
    visibility,
    background,
    ratio: z.enum(["50-50", "33-67", "67-33"]).optional(),
    left: column,
    right: column,
  }),
  z.looseObject({
    type: z.literal("link_card"),
    visibility,
    background,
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
    background,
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
    background,
    images: z.array(
      z.looseObject({ image_url: text, alt: text, caption: maybeText, url: maybeText }),
    ),
    columns: depth,
    mobile_columns: z.literal([1, 2]).optional(),
  }),
  z.looseObject({
    type: z.literal("table"),
    visibility,
    background,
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
    background,
    title: maybeText,
    depth,
    numbered: flag,
    linked: flag,
  }),
  z.looseObject({
    type: z.literal("link_list"),
    visibility,
    background,
    title: maybeText,
    items: z.array(z.looseObject({ label: text, url: text, description: maybeText })),
  }),
  z.looseObject({
    type: z.literal("quote"),
    visibility,
    background,
    body: text,
    cite: maybeText,
    variant: z.enum(["bar", "large"]).optional(),
  }),
  z.looseObject({ type: z.literal("divider"), visibility, background }),
  z.looseObject({ type: z.literal("spacer"), visibility, background, height: number.optional() }),
  z.looseObject({ type: z.literal("code"), visibility, background, code: text }),
  z.looseObject({ type: z.literal("event"), visibility, background, event_id: text }),
  z.looseObject({
    type: z.literal("poll"),
    visibility,
    background,
    question: text,
    answers: strings,
    allow_comments: flag,
    show_results: flag,
  }),
  z.looseObject({ type: z.literal("custom_html"), visibility, background, html: text }),
]) satisfies z.ZodType<NewsletterBlock>;

const font = z
  .enum([
    "system",
    "host-grotesk",
    "inter",
    "geist",
    "instrument-sans",
    "source-serif",
    "newsreader",
    "lora",
    "fraunces",
    "jetbrains-mono",
  ])
  .optional();
export const websiteChangesSchema = z.looseObject({
  slug: text.optional(),
  title: maybeText,
  description: maybeText,
  author: z
    .looseObject({
      name: maybeText,
      photo_url: maybeText,
      bio: maybeText,
      links: z
        .array(
          z.looseObject({
            platform: z.enum([
              "website",
              "x",
              "linkedin",
              "instagram",
              "youtube",
              "bluesky",
              "threads",
              "tiktok",
              "github",
              "mastodon",
              "substack",
              "medium",
            ]),
            url: text,
            label: text.optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  language: z
    .enum([
      "en",
      "fr",
      "es",
      "de",
      "it",
      "pt",
      "nl",
      "sv",
      "da",
      "nb",
      "fi",
      "pl",
      "cs",
      "ro",
      "hu",
      "tr",
      "el",
      "ru",
      "uk",
      "ar",
      "he",
      "hi",
      "ja",
      "ko",
      "zh",
    ])
    .nullish(),
  analytics: z
    .looseObject({
      provider: z.enum([
        "google_analytics",
        "plausible",
        "fathom",
        "umami",
        "simple_analytics",
        "meta_pixel",
      ]),
      id: maybeText,
    })
    .nullish(),
  pinned_newsletter_id: maybeText,
  design: z
    .looseObject({
      accent: text.optional(),
      background: text.optional(),
      heading_font: font,
      body_font: font,
      heading_size: z.enum(["large", "medium", "small"]).optional(),
      heading_weight: z.enum(["regular", "semibold", "bold"]).optional(),
      heading_color: z.enum(["text", "muted", "accent"]).optional(),
      corners: z.enum(["round", "soft", "square"]).optional(),
      width: z.enum(["narrow", "wide"]).optional(),
      layout: z.enum(["cards", "list", "posts"]).optional(),
      color_mode: z.enum(["auto", "light", "dark"]).optional(),
      dark_background: text.nullable().optional(),
      dark_accent: text.nullable().optional(),
      reader_mode_switch: flag,
      header_style: z.enum(["logo-and-title", "logo-only"]).optional(),
      nav_archive: flag,
      nav_about: flag,
      nav_rss: flag,
      logo_url: text.nullable().optional(),
      show_author_card: flag,
      show_signup: flag,
      signup_note: text.optional(),
      show_signup_note: flag,
      about_url: text.nullable().optional(),
      footer_text: text.optional(),
      footer_rss: flag,
      show_shipmail_badge: flag,
    })
    .optional(),
}) satisfies z.ZodType<UpdateNewsletterWebsiteParams>;
