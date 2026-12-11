export type CapabilityResourceConstraints = {
  readonly mailbox_ids: readonly string[] | null;
  readonly domain_ids: readonly string[] | null;
  readonly audience_ids: readonly string[] | null;
  readonly resource_semantics: "legacy-intersection" | "union-v2";
  /**
   * True when the key holds email to outside addresses for review: a send or reply to an address
   * outside the organization's own domains is saved as a draft instead of being sent.
   */
  readonly hold_external_sends: boolean;
};

export type CapabilityOrganization = {
  /** IANA zone used when a request and the credential's user name none, or null. */
  readonly default_timezone: string | null;
  /** Whether AI models and automatic sending are in effect for the organization now. */
  readonly ai: {
    readonly models_enabled: boolean;
    readonly automatic_send_enabled: boolean;
  };
};

export type CapabilityAliases = {
  /** Aliases the organization has now, on every mailbox. */
  readonly used: number;
  /** The most the plan allows, or null when unlimited. */
  readonly limit: number | null;
};

/** A count the organization's plan caps. */
export type CapabilityUsage = {
  /** How many the organization has now. */
  readonly used: number;
  /** The most the plan allows, or null when unlimited. */
  readonly limit: number | null;
};

/** A count the organization's plan caps over a period that resets. */
export type CapabilityPeriodUsage = CapabilityUsage & {
  /** When the count resets, as an ISO 8601 timestamp. */
  readonly resets_at: string;
};

export type CapabilityLimits = {
  /** Mailboxes the organization has now. */
  readonly mailboxes: CapabilityUsage;
  /** Messages sent this UTC calendar month. Resets at the start of the next one. */
  readonly monthly_sends: CapabilityPeriodUsage;
  /** Recipients sent to today. Resets at 00:00 UTC. */
  readonly daily_recipients: CapabilityPeriodUsage & {
    /**
     * True while Shipmail throttles the organization's sending. `limit` is then already the
     * throttled, halved limit.
     */
    readonly throttled: boolean;
  };
};

export type CapabilitiesResponse = {
  readonly capability_version: string;
  readonly scopes: readonly string[];
  readonly constraints: CapabilityResourceConstraints;
  readonly allowed_mcp_tools: readonly string[];
  readonly aliases: CapabilityAliases;
  readonly organization: CapabilityOrganization;
  /** How much of the plan's mailbox, monthly send and daily recipient limits is used. */
  readonly limits: CapabilityLimits;
};
