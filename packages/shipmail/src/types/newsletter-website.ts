import type { NewsletterBlock } from "./newsletter.js";
import type { NewsletterDesign, NewsletterDesignFont } from "./newsletter-design.js";

export type NewsletterWebsiteDesign = {
  /** `ink` follows the text color, or a `#rrggbb` color. */
  readonly accent: string;
  /** `paper`, `white`, `cream`, `gray`, or a `#rrggbb` color. */
  readonly background: string;
  readonly heading_font: NewsletterDesignFont;
  readonly body_font: NewsletterDesignFont;
  readonly heading_size: "large" | "medium" | "small";
  readonly heading_weight: "regular" | "semibold" | "bold";
  readonly heading_color: "text" | "muted" | "accent";
  readonly corners: "round" | "soft" | "square";
  readonly width: "narrow" | "wide";
  /** The home page: cover cards, a plain list, or whole issues one after another. */
  readonly layout: "cards" | "list" | "posts";
  readonly color_mode: "auto" | "light" | "dark";
  readonly dark_background: string | null;
  readonly dark_accent: string | null;
  readonly reader_mode_switch: boolean;
  readonly header_style: "logo-and-title" | "logo-only";
  readonly nav_archive: boolean;
  readonly nav_about: boolean;
  readonly nav_rss: boolean;
  readonly logo_url: string | null;
  /** Needs an author name, a bio and a photo. */
  readonly show_author_card: boolean;
  readonly show_signup: boolean;
  /** Up to 140 characters. Empty shows the automatic line. */
  readonly signup_note: string;
  readonly show_signup_note: boolean;
  readonly about_url: string | null;
  /** Up to 200 characters. Empty shows the copyright line. */
  readonly footer_text: string;
  readonly footer_rss: boolean;
  /** `false` hides the badge only while `can_hide_shipmail_badge` is true. */
  readonly show_shipmail_badge: boolean;
};

export type NewsletterWebsiteLinkPlatform =
  | "website"
  | "x"
  | "linkedin"
  | "instagram"
  | "youtube"
  | "bluesky"
  | "threads"
  | "tiktok"
  | "github"
  | "mastodon"
  | "substack"
  | "medium";

export type NewsletterWebsiteLanguage =
  | "en"
  | "fr"
  | "es"
  | "de"
  | "it"
  | "pt"
  | "nl"
  | "sv"
  | "da"
  | "nb"
  | "fi"
  | "pl"
  | "cs"
  | "ro"
  | "hu"
  | "tr"
  | "el"
  | "ru"
  | "uk"
  | "ar"
  | "he"
  | "hi"
  | "ja"
  | "ko"
  | "zh";

export type NewsletterWebsiteAnalyticsProvider =
  | "google_analytics"
  | "plausible"
  | "fathom"
  | "umami"
  | "simple_analytics"
  | "meta_pixel";

export type NewsletterWebsite = {
  readonly object: "newsletter_website";
  readonly audience_id: string;
  /** False while nothing is saved. The values are then what a first save starts from. */
  readonly saved: boolean;
  readonly published: boolean;
  /** Null while the website is not published. */
  readonly url: string | null;
  readonly slug: string;
  readonly title: string | null;
  readonly description: string | null;
  readonly author: {
    readonly name: string | null;
    readonly photo_url: string | null;
    readonly bio: string | null;
    readonly links: readonly {
      readonly platform: NewsletterWebsiteLinkPlatform;
      readonly url: string;
      readonly label: string;
    }[];
  };
  readonly language: string | null;
  readonly analytics: { readonly provider: string; readonly id: string | null } | null;
  readonly pinned_newsletter_id: string | null;
  /** The design readers see. */
  readonly design: NewsletterWebsiteDesign;
  /** Fields the published newsletter design sets. Change them with `updateDesign`. */
  readonly design_locked_fields: readonly string[];
  readonly domain: {
    readonly hostname: string | null;
    readonly status: string | null;
    readonly error: string | null;
    /** Point a CNAME record of your hostname here. */
    readonly cname_target: string | null;
    /** A hostname that waits for its TXT record. */
    readonly pending: {
      readonly hostname: string;
      readonly txt_name: string;
      readonly txt_value: string;
    } | null;
  };
  readonly public_issue_count: number;
  readonly can_hide_shipmail_badge: boolean;
};

/** A missing field keeps its value. Null clears it. */
export type UpdateNewsletterWebsiteParams = {
  readonly slug?: string | undefined;
  readonly title?: string | null | undefined;
  readonly description?: string | null | undefined;
  readonly author?:
    | {
        readonly name?: string | null | undefined;
        readonly photo_url?: string | null | undefined;
        readonly bio?: string | null | undefined;
        /** Replaces every link. One per platform, except `website`. */
        readonly links?:
          | readonly {
              readonly platform: NewsletterWebsiteLinkPlatform;
              /** A profile URL, or the handle on the platform. */
              readonly url: string;
              /** For platform `website` only. */
              readonly label?: string | undefined;
            }[]
          | undefined;
      }
    | undefined;
  /** The language the publication is written in, such as `en`. Null: not set. */
  readonly language?: NewsletterWebsiteLanguage | null | undefined;
  readonly analytics?:
    | {
        readonly provider: NewsletterWebsiteAnalyticsProvider;
        readonly id?: string | null | undefined;
      }
    | null
    | undefined;
  /** An issue of this audience that the website shows. */
  readonly pinned_newsletter_id?: string | null | undefined;
  readonly design?:
    | {
        readonly [Field in keyof NewsletterWebsiteDesign]?:
          | NewsletterWebsiteDesign[Field]
          | undefined;
      }
    | undefined;
};

export type NewsletterImageView = "desktop" | "phone" | "dark";

export type NewsletterPreviewImage = {
  readonly view: NewsletterImageView;
  /** A tall page comes in parts, numbered from 1, top to bottom. */
  readonly part: number;
  readonly parts: number;
  readonly width: number;
  readonly height: number;
  readonly mime_type: string;
  /** Base64. */
  readonly data: string;
};

type PreviewPictures = {
  readonly images: readonly NewsletterPreviewImage[];
  /** True when the page is taller than the pictures show. */
  readonly truncated: boolean;
};

export type PreviewNewsletterWebsiteParams = {
  readonly changes?: UpdateNewsletterWebsiteParams | undefined;
  /** Also return the home page as pictures. */
  readonly views?: readonly NewsletterImageView[] | undefined;
};

export type NewsletterWebsitePreview = PreviewPictures & {
  readonly object: "newsletter_website_preview";
  readonly audience_id: string;
  /** Shows the website with the change for 1 hour, without a sign-in. */
  readonly preview_url: string;
  readonly expires_at: string;
};

export type NewsletterDesignPresetId =
  | "classic"
  | "modern"
  | "editorial"
  | "brutalist"
  | "minimal"
  | "bold";

export type PreviewAudienceDesignParams = {
  /** Missing: the saved draft design. */
  readonly design?: NewsletterDesign | undefined;
  /** Which sample content to show. Defaults to modern. */
  readonly layout?: NewsletterDesignPresetId | undefined;
  readonly views?: readonly NewsletterImageView[] | undefined;
};

export type NewsletterDesignPreview = PreviewPictures & {
  readonly object: "newsletter_design_preview";
  readonly audience_id: string;
  readonly html: string;
};

export type PreviewNewsletterImagesParams = {
  /** Defaults to desktop. */
  readonly views?: readonly NewsletterImageView[] | undefined;
  readonly design?: NewsletterDesign | undefined;
};

export type NewsletterPreviewImages = PreviewPictures & {
  readonly object: "newsletter_preview_images";
};

export type NewsletterStartingPointKind = "designs" | "layouts" | "templates" | "sections";

export type ListNewsletterStartingPointsParams = {
  readonly kind: NewsletterStartingPointKind;
  /** Return only this one, with its blocks or design. */
  readonly id?: string | undefined;
  /** Keeps this audience's logo and accent color in the designs. */
  readonly audience_id?: string | undefined;
  /** Gives a layout this illustrated cover. */
  readonly cover?: "agentic" | "saas" | "playful" | "developer" | undefined;
  /** The language of the names and the sample text. Defaults to en. */
  readonly language?: "en" | "fr" | "es" | undefined;
};

export type NewsletterStartingPoint = {
  readonly object: "newsletter_starting_point";
  readonly kind: NewsletterStartingPointKind;
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  /** The type of each block, in order. Null for a design. */
  readonly block_types: readonly string[] | null;
  /** Filled only when one is asked for by id. */
  readonly blocks: readonly NewsletterBlock[] | null;
  /** Filled only for a design asked for by id. */
  readonly design: NewsletterDesign | null;
};

export type ListNewsletterStartingPointsResponse = {
  readonly data: readonly NewsletterStartingPoint[];
};

export type NewsletterAuthor = {
  readonly object: "newsletter_author";
  readonly id: string;
  readonly audience_id: string;
  readonly name: string;
  readonly photo_url: string | null;
  readonly show_in_email: boolean;
  readonly show_on_web: boolean;
  /** Replies to an issue by this author go to this mailbox. */
  readonly reply_to_mailbox_id: string | null;
};

export type CreateNewsletterAuthorParams = {
  readonly name: string;
  readonly photo_url?: string | null | undefined;
  /** Defaults to true. */
  readonly show_in_email?: boolean | undefined;
  /** Defaults to true. */
  readonly show_on_web?: boolean | undefined;
  readonly reply_to_mailbox_id?: string | null | undefined;
};

export type UpdateNewsletterAuthorParams = {
  readonly [Field in keyof CreateNewsletterAuthorParams]?:
    | CreateNewsletterAuthorParams[Field]
    | undefined;
};

export type ListNewsletterAuthorsResponse = {
  readonly data: readonly NewsletterAuthor[];
};
