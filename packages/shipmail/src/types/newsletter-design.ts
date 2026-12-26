export type NewsletterDesignFont =
  | "system"
  | "host-grotesk"
  | "inter"
  | "geist"
  | "instrument-sans"
  | "source-serif"
  | "newsreader"
  | "lora"
  | "fraunces"
  | "jetbrains-mono";

type DesignColor = { readonly light: string; readonly dark?: string | null | undefined };
type DesignCorners = "round" | "soft" | "square";
type DesignAlign = "left" | "center" | "right";
type DesignText = "text" | "muted" | "accent";

export type NewsletterDesign = {
  readonly brand: {
    readonly logoUrl: string | null;
    readonly logoWidth: number;
    readonly name: string;
  };
  readonly colors: Readonly<
    Record<"accent" | "text" | "muted" | "background" | "surface" | "border", DesignColor>
  > & {
    /** A second brand color. A section, button or number can use it. */
    readonly highlight?: DesignColor | undefined;
  };
  readonly type: {
    readonly headingFont: NewsletterDesignFont;
    readonly bodyFont: NewsletterDesignFont;
    readonly baseSize: 15 | 16 | 17;
    readonly headingScale: "small" | "medium" | "large";
    readonly headingWeight: 400 | 600 | 700;
    readonly headingCase: "as-written" | "uppercase";
    readonly headingColor: DesignText;
  };
  readonly shape: {
    readonly corners: DesignCorners;
    readonly borderWeight: "hairline" | "heavy";
    readonly contentWidth: 600 | 640;
    readonly contentCard: boolean;
    readonly spacingDensity: "compact" | "comfortable" | "spacious";
  };
  readonly components: {
    readonly buttonStyle: "filled" | "outline" | "pill";
    readonly buttonColor: "accent" | "text" | "highlight";
    readonly dividerStyle: "solid" | "dashed" | "dotted";
    readonly imageCorners: DesignCorners;
    readonly linkUnderline: boolean;
  };
  readonly header: {
    readonly style: "none" | "logo" | "logo-and-name" | "name-only";
    readonly align: DesignAlign;
    readonly background: "none" | "accent";
    readonly showIssueDate: boolean;
  };
  readonly footer: {
    readonly align: DesignAlign;
    readonly socialLinks: boolean;
    readonly textColor: DesignText;
  };
  readonly darkMode: boolean;
};

export type PublishAudienceDesignBody = {
  readonly expected_draft: NewsletterDesign;
};

export type NewsletterDesignState = {
  readonly object: "newsletter_design";
  readonly audience_id: string;
  readonly draft: NewsletterDesign;
  readonly published_version_id: string | null;
  readonly published: NewsletterDesign | null;
};
