export const API_KEY_SCOPES = [
  "*",
  "audiences:read",
  "audiences:write",
  "automations:read",
  "automations:write",
  "booking_pages:read",
  "booking_pages:write",
  "booking_settings:read",
  "booking_settings:write",
  "calendar:read",
  "calendar:write",
  "customers:read",
  "customers:write",
  "domains:read",
  "domains:write",
  "files:read",
  "files:write",
  "mailboxes:read",
  "mailboxes:export",
  "mailboxes:write",
  "mailbox_credentials:read",
  "mailbox_credentials:write",
  "mailbox_forwarding:read",
  "mailbox_forwarding:write",
  "mailbox_rules:read",
  "mailbox_rules:write",
  "members:read",
  "members:write",
  "organization:read",
  "organization:write",
  "messages:read",
  "messages:review",
  "messages:write",
  "messages:delete",
  "drafts:write",
  "drafts:compose",
  "drafts:send",
  "messages:send",
  "newsletters:read",
  "newsletters:write",
  "newsletters:draft",
  "threads:read",
  "webhooks:read",
  "webhooks:write",
  "suppressions:read",
  "suppressions:write",
  "templates:read",
  "templates:write",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_SCOPE_DESCRIPTIONS: Readonly<Record<ApiKeyScope, string>> = {
  "*": "All API endpoints in this organization.",
  "audiences:read": "List and retrieve newsletter audiences and their subscribers.",
  "audiences:write": "Create audiences and add, update, or remove their subscribers.",
  "automations:read": "List and retrieve assistant automations.",
  "automations:write": "Create, update, and manually run assistant automations.",
  "booking_pages:read": "List and retrieve booking pages.",
  "booking_pages:write": "Create, update, and delete booking pages.",
  "booking_settings:read":
    "Read the organization's booking accent, corners, badge setting, and embed sites.",
  "booking_settings:write":
    "Change the organization's booking accent, corners, badge setting, and embed sites.",
  "calendar:read": "List and retrieve calendar events and open availability.",
  "calendar:write": "Create, update, and delete calendar events.",
  "customers:read": "List and retrieve customers, reply times, and customer fields.",
  "customers:write": "Create, update, sync, and delete customers.",
  "domains:read": "List, retrieve, and verify domains.",
  "domains:write": "Create, update, and delete domains.",
  "files:read": "List Team files and folders in Drive, and download files.",
  "files:write": "Upload files, create folders, and rename, move, or trash Team items in Drive.",
  "mailboxes:read": "List and retrieve mailboxes.",
  "mailboxes:export": "Create and download mailbox content exports.",
  "mailboxes:write":
    "Create, update, suspend, resume, and delete mailboxes. Does not include setting mailbox passwords.",
  "mailbox_credentials:read":
    "List revocable app passwords and transactional SMTP credentials for allowed mailboxes.",
  "mailbox_credentials:write":
    "Set primary mailbox passwords, and create and revoke app passwords and transactional SMTP credentials for allowed mailboxes.",
  "mailbox_forwarding:read": "List forwarding destinations for allowed mailboxes.",
  "mailbox_forwarding:write": "Create and remove forwarding destinations for allowed mailboxes.",
  "mailbox_rules:read": "List deterministic server-side rules for allowed mailboxes.",
  "mailbox_rules:write": "Create, replace, and remove deterministic rules for allowed mailboxes.",
  "members:read": "List and retrieve organization members.",
  "members:write":
    "Invite people, cancel invitations, and share or unshare mailboxes with members.",
  "organization:read": "Read organization settings: default timezone and AI settings.",
  "organization:write":
    "Change organization settings: default timezone, and whether AI models are on.",
  "messages:read": "List and retrieve messages.",
  "messages:review": "Inspect and release messages held by API-agent security review.",
  "messages:write":
    "Update and move messages, including to Trash, manage folders, and inject sandbox messages.",
  "messages:delete": "Permanently delete messages already in Trash or Junk.",
  "drafts:write": "Create agent-safe reply drafts with server-derived recipients.",
  "drafts:compose": "Save new-message drafts to a mailbox's Drafts folder for review. Cannot send.",
  "drafts:send": "Send reply drafts that already exist. Cannot write new email.",
  "messages:send": "Send messages, replies, and approved reply drafts.",
  "newsletters:read": "List and retrieve newsletter drafts and campaigns.",
  "newsletters:write": "Create, update, test, schedule, cancel, and resume newsletters.",
  "newsletters:draft":
    "Create, update, and duplicate newsletter drafts, upload assets, run preflight, and send tests.",
  "threads:read": "List threads and retrieve thread messages.",
  "webhooks:read": "List webhooks, retrieve webhooks, and list deliveries.",
  "webhooks:write": "Create, update, delete, test, and rotate webhooks.",
  "suppressions:read": "List suppressed recipient addresses.",
  "suppressions:write": "Remove addresses from the suppression list.",
  "templates:read": "List, retrieve, and render email templates and their versions.",
  "templates:write": "Create, update, publish, restore, and delete email templates.",
};

export function isApiKeyScope(value: string): value is ApiKeyScope {
  return API_KEY_SCOPES.some((scope) => scope === value);
}

export function apiKeyScopesGrant(
  grantedScopes: readonly string[],
  requiredScope: ApiKeyScope | "public",
): boolean {
  if (requiredScope === "public") return true;
  return grantedScopes.includes("*") || grantedScopes.includes(requiredScope);
}
