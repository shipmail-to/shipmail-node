# Shipmail TypeScript SDK

[![npm version](https://img.shields.io/npm/v/shipmail.svg)](https://www.npmjs.com/package/shipmail)
[![npm downloads](https://img.shields.io/npm/dm/shipmail.svg)](https://www.npmjs.com/package/shipmail)
[![bundle size](https://img.shields.io/bundlephobia/minzip/shipmail.svg)](https://bundlephobia.com/package/shipmail)
[![types](https://img.shields.io/npm/types/shipmail.svg)](https://www.npmjs.com/package/shipmail)
[![license](https://img.shields.io/npm/l/shipmail.svg)](./LICENSE)

Official TypeScript SDK for the [Shipmail](https://shipmail.to) API. Zero runtime dependencies. Native `fetch`. Full TypeScript types. ESM and CommonJS.

**Runtimes**: Node.js 18+, Bun, Deno. Webhook verification uses `node:crypto` (enable `nodejs_compat` on Cloudflare Workers if you verify webhooks there).

## Contents

- [Install](#install)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Domains](#domains)
- [Mailboxes](#mailboxes)
- [Team files](#team-files)
- [Messages](#messages)
- [Templates](#templates)
- [Transactional domains and senders](#transactional-domains-and-senders)
- [SMTP credentials](#smtp-credentials)
- [Scheduled messages and attachments](#scheduled-messages-and-attachments)
- [Sandbox](#sandbox)
- [Threads](#threads)
- [Reply scans](#reply-scans)
- [Webhooks](#webhooks)
- [Suppressions](#suppressions)
- [Audiences](#audiences)
- [Newsletters](#newsletters)
- [Status](#status)
- [Pagination](#pagination)
- [Webhook verification](#webhook-verification)
- [Per-request options](#per-request-options)
- [Idempotency](#idempotency)
- [Cancellation](#cancellation)
- [Custom fetch and proxies](#custom-fetch-and-proxies)
- [Errors](#errors)
- [Retries](#retries)
- [Bundling](#bundling)
- [Testing](#testing)
- [License](#license)
- [Links](#links)

## Install

```bash
bun add shipmail
# or
npm install shipmail
# or
pnpm add shipmail
```

## Quick start

Set `SHIPMAIL_API_KEY` to a [test key](https://shipmail.to/docs/api/sandbox#create-a-test-key) with the `messages:send` scope. Replace `mbx_123` with your [mailbox ID](https://shipmail.to/docs/api/mailboxes#find-a-mailbox-id). The sandbox simulates delivery.

```ts
import { ShipmailClient, isHeldMessage } from "shipmail";

const apiKey = process.env.SHIPMAIL_API_KEY;
if (!apiKey?.startsWith("sm_test_")) throw new Error("Set SHIPMAIL_API_KEY to a test key");

const shipmail = new ShipmailClient(apiKey);
const result = await shipmail.messages.send({
  mailbox_id: "mbx_123",
  to: ["recipient@example.com"],
  subject: "Hello from Shipmail",
  text: "It works.",
});

if (isHeldMessage(result)) console.log("Held for review", result.draft_id);
else console.log("Sandbox message", result.id);
```

For live requests, use the [configuration example](#configuration) with a live key that has the required scopes.

## Configuration

```ts
import { ShipmailClient } from "shipmail";

const apiKey = process.env.SHIPMAIL_API_KEY;
if (!apiKey) throw new Error("Set SHIPMAIL_API_KEY");

const shipmail = new ShipmailClient({
  apiKey,
  baseUrl: "https://shipmail.to/api/v1",
  maxRetries: 2,
  timeout: 30_000,
  defaultHeaders: { "x-app-name": "my-app" },
});
```

| Option           | Type                     | Default                      | Description                                                         |
| ---------------- | ------------------------ | ---------------------------- | ------------------------------------------------------------------- |
| `apiKey`         | `string`                 | required                     | Shipmail API key (`sm_live_...`).                                   |
| `baseUrl`        | `string`                 | `https://shipmail.to/api/v1` | API base URL.                                                       |
| `maxRetries`     | `number`                 | `2`                          | Retry count for eligible requests. Up to `maxRetries + 1` attempts. |
| `timeout`        | `number`                 | `30_000`                     | Per-request timeout in ms.                                          |
| `fetch`          | `typeof fetch`           | `globalThis.fetch`           | Custom fetch implementation.                                        |
| `defaultHeaders` | `Record<string, string>` | `{}`                         | Headers added to every request.                                     |

## Domains

```ts
await shipmail.domains.create({ name: "example.com" });
await shipmail.domains.list({ limit: 10 });
await shipmail.domains.get("dom_...");
await shipmail.domains.getDnsRecords("dom_...");
await shipmail.domains.getHealth("dom_...");
await shipmail.domains.update("dom_...", { catch_all_mailbox_id: "mbx_..." });
await shipmail.domains.delete("dom_...");
await shipmail.domains.verify("dom_...");
await shipmail.domains.search({ keyword: "example" });
await shipmail.domains.register({
  name: "example.com",
  years: 1,
  contact: {
    first_name: "Jane",
    last_name: "Doe",
    address1: "1 Main St",
    /* ... */
  },
});
```

## Mailboxes

```ts
await shipmail.mailboxes.create({
  domain_id: "dom_...",
  address: "hello",
  password: "StrongPass123",
  display_name: "Hello",
});
await shipmail.mailboxes.list({ domain_id: "dom_..." });
await shipmail.mailboxes.get("mbx_...");
await shipmail.mailboxes.update("mbx_...", { display_name: "New Name" });
await shipmail.mailboxes.suspend("mbx_...");
await shipmail.mailboxes.resume("mbx_...");
await shipmail.mailboxes.resetPassword("mbx_...", { password: "NewPassword1" });
const forwarding = await shipmail.mailboxes.createForwarding("mbx_...", {
  destination: "owner@example.net",
  recipient: "support@example.com",
});
// Forwards nothing by itself: a rule with { type: "forward", forwarding_id } sends mail to it.
const accountant = await shipmail.mailboxes.createForwarding("mbx_...", {
  destination: "accountant@example.net",
  rules_only: true,
});
// New destinations skip bounces and automatic replies. Send the same destination with
// skip_automated: false to forward them too. The destination changes in place, with no new
// confirmation; a pending one keeps its confirmation link.
await shipmail.mailboxes.createForwarding("mbx_...", {
  destination: "accountant@example.net",
  skip_automated: false,
});
const forwardingList = await shipmail.mailboxes.listForwarding("mbx_...");
await shipmail.mailboxes.deleteForwarding("mbx_...", forwarding.id);
const appPassword = await shipmail.mailboxes.createAppPassword("mbx_...", {
  name: "Desktop mail",
  expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
});
const appPasswords = await shipmail.mailboxes.listAppPasswords("mbx_...");
await shipmail.mailboxes.revokeAppPassword("mbx_...", appPassword.id);
const folders = await shipmail.mailboxes.listFolders("mbx_...");
const folder = await shipmail.mailboxes.createFolder("mbx_...", {
  name: "VIP",
  parent_id: null,
});
await shipmail.mailboxes.updateFolder("mbx_...", folder.id, { name: "VIP Clients" });
await shipmail.mailboxes.deleteFolder("mbx_...", folder.id);
const identities = await shipmail.mailboxes.listIdentities("mbx_...");
const currentRules = await shipmail.mailboxes.getRules("mbx_...");
const updatedRules = await shipmail.mailboxes.updateRules("mbx_...", {
  rules: [
    ...currentRules.rules,
    {
      id: crypto.randomUUID(),
      name: "Flag invoices",
      enabled: true,
      position: currentRules.rules.length,
      match_mode: "all",
      stop: false,
      conditions: [{ type: "subject_contains", value: "invoice" }],
      actions: [{ type: "star" }, { type: "send_webhook" }],
    },
  ],
});
await shipmail.mailboxes.delete("mbx_...");

await shipmail.mailboxes.updateAutoReply("mbx_...", {
  enabled: true,
  subject: "Out of office",
  body: "Back on Monday.",
  from_date: "2026-06-01",
  to_date: "2026-06-07",
});

const mailboxId = "550e8400-e29b-41d4-a716-446655440000";
const inbox = await shipmail.mailboxes.listInboxMessages(mailboxId, {
  after: "2025-07-20T00:00:00.000Z",
  before: "2026-07-20T00:00:00.000Z",
  limit: 50,
});
const invoices = await shipmail.mailboxes.listInboxMessages(mailboxId, {
  from: "billing@vendor.example",
  subject: "invoice",
  has_attachment: true,
});
const exact = await shipmail.mailboxes.getInboxMessage(mailboxId, inbox.data[0].id);

// Changing API-agent hold requires both mailboxes:write and messages:review.
await shipmail.mailboxes.update(mailboxId, { agent_security_hold: true });
// Use a separate securityReview credential to inspect and release the exact snapshot.
const reviewer = new ShipmailClient({ apiKey: process.env.SHIPMAIL_REVIEW_API_KEY! });
const reviewed = await reviewer.mailboxes.getInboxMessage(mailboxId, exact.id);
await reviewer.mailboxes.releaseInboxMessageSecurity(mailboxId, reviewed.id, {
  decision: "release",
  reason: "Reviewed against the customer request",
  expected_content_sha256: reviewed.security.content_sha256,
});

const queue = await shipmail.mailboxes.listInboxThreads(mailboxId, {
  attention_state: "needs_reply",
  after: "2025-07-20T00:00:00.000Z",
});
const candidate = queue.data[0];
// `conversation_id` is the ID to store. `thread_id` is deprecated: it still works and its
// value is unchanged, but the mail server can re-thread it when conversations merge.
const draft = await shipmail.mailboxes.createInboxReplyDraft(mailboxId, candidate.conversation_id, {
  text: "Thanks for the note.",
  expected_version: candidate.version,
});
// `removed_formatting` lists what the HTML sanitiser dropped, such as "table" or "h4".
console.log(draft.removed_formatting);

// Read and revise a draft before sending. The new body replaces the old one.
await shipmail.mailboxes.listInboxReplyDrafts(mailboxId, candidate.conversation_id);
await shipmail.mailboxes.getInboxReplyDraft(mailboxId, candidate.conversation_id, draft.id);
await shipmail.mailboxes.updateInboxReplyDraft(mailboxId, candidate.conversation_id, draft.id, {
  html: "<p>Thanks for the note.</p><p>I will send the contract today.</p>",
});

// Read and approve the final snapshot. Any later subject/body edit fails with 409.
const approved = await shipmail.mailboxes.getInboxReplyDraft(
  mailboxId,
  candidate.conversation_id,
  draft.id,
);
if (!approved.content_sha256) throw new Error("Draft content is incomplete; read it again.");
await shipmail.mailboxes.sendInboxReplyDraft(mailboxId, candidate.conversation_id, draft.id, {
  expectedContentSha256: approved.content_sha256,
});

// Or discard it. Drafts that are sending or sent cannot be deleted.
// await shipmail.mailboxes.deleteInboxReplyDraft(mailboxId, candidate.conversation_id, draft.id);

// A full thread read carries `version` too: pass it as `expected_version`.
const thread = await shipmail.mailboxes.getInboxThread(mailboxId, candidate.conversation_id);
console.log(thread.version);

// Save a new message to Drafts for a person to review and send. This never sends.
const newDraft = await shipmail.mailboxes.createInboxDraft(mailboxId, {
  to: ["jane@example.com"],
  subject: "Quick intro",
  text: "Hi Jane,",
});

// Correct it. Its id and review_url stay the same, and this never sends.
await shipmail.mailboxes.updateInboxDraft(mailboxId, newDraft.id, { text: "Hi Jane, thanks." });
```

## Team files

Use `shipmail.files` for the Team space in Drive. My Drive stays private. The API key owner needs a seat. Keys restricted to specific mailboxes, domains or audiences cannot access Drive.

With `files:read`, list the files and folders at the Team root. To list a folder instead, pass `{ folder_id: folderId }` to `listAutoPaginating`.

```ts
for await (const item of shipmail.files.listAutoPaginating()) {
  console.log(item.id, item.kind, item.name);
}
```

With `files:write`, upload a file to the Team root. To upload into a folder, include its ID as `parent_id`.

```ts
const file = await shipmail.files.upload({
  name: "notes.txt",
  content_type: "text/plain",
  data: new TextEncoder().encode("Meeting notes"),
});
console.log(file.id);
```

See the [Files API](https://shipmail.to/docs/api/files) for downloads, moves, renames and upload limits.

## Messages

```ts
await shipmail.messages.send({
  mailbox_id: "mbx_...",
  to: [{ address: "user@example.com" }],
  cc: [{ address: "cc@example.com" }],
  subject: "Hello",
  text: "Hi there",
  html: "<p>Hi there</p>",
  client_reference: "crm-123",
  metadata: { campaign: "onboarding" },
  source_rfc_message_id: "<crm-123@example.com>",
});

const sameMessage = await shipmail.messages.list({ client_reference: "crm-123" });
await shipmail.messages.list({ mailbox_id: "mbx_...", limit: 25 });
const analytics = await shipmail.messages.listAnalytics({
  updated_after: "2026-07-01T00:00:00.000Z",
  limit: 100,
});
// Follow analytics.pagination.next_cursor, then persist analytics.pagination.snapshot_at.
await shipmail.messages.get("msg_...");

await shipmail.messages.reply("msg_...", {
  to: [{ address: "user@example.com" }],
  text: "Thanks for your email.",
});
```

### Held for review

An API key can hold email to outside addresses for review (`constraints.hold_external_sends` in
`capabilities.get()`). For such a key, when any To, Cc or Bcc recipient is outside your
organization's own domains, `messages.send`, `messages.reply` and `threads.reply` save the email as
a draft in the sending mailbox and return a `HeldMessage` (HTTP 202) instead of a `Message`.
Nothing was sent: a person reviews and sends the draft from Shipmail.

```ts
import { isHeldMessage } from "shipmail";

const result = await shipmail.messages.send(params);
if (isHeldMessage(result)) {
  result.draft_id; // the draft waiting for review
  result.external_recipients; // the outside addresses
} else {
  result.id; // the sent message
}
```

Every other path that would email an outside address for such a key, including a send with
`scheduled_at`, `verification_code` or `headers`, throws an `AuthorizationError` with
`code: "external_send_requires_review"`.

## Templates

Store a subject and body with `{{key}}` variables, publish it, then send it by ID. A send uses the
published version unless it pins another, so editing the draft never changes what goes out.

```ts
const template = await shipmail.templates.create({
  name: "Welcome",
  subject: "Welcome, {{name}}",
  html: "<p>Hi {{name}}, you are on the {{plan}} plan.</p>",
  fallbacks: { plan: "Free" }, // a key without a fallback is required at send time
  publish: true, // also publish the draft as version 1
});

// Preview the draft, or a published version, with sample values
const preview = await shipmail.templates.render(template.id, {
  variables: { name: "Ada" },
});

await shipmail.messages.send({
  from: "hello@example.com",
  to: ["ada@example.com"],
  template: { id: template.id, variables: { name: "Ada" } }, // no subject, html or text
});

await shipmail.templates.update(template.id, { subject: "Welcome aboard, {{name}}" }); // draft only
await shipmail.templates.publish(template.id); // version 2
await shipmail.templates.listVersions(template.id);
await shipmail.templates.getVersion(template.id, 1);
await shipmail.templates.restoreVersion(template.id, 1); // copies version 1 into the draft
await shipmail.templates.list({ limit: 25 });
await shipmail.templates.delete(template.id);
```

A send naming an unknown template fails with `NotFoundError`. A template that was never published,
a required variable left out, or a variable the template does not use fails with
`ValidationError`, whose `details[].code` is `template_not_published`, `missing_variable` or
`unknown_variable`.

## Transactional domains and senders

A transactional domain is a sending subdomain of one of your verified domains, such as
`mail.example.com`. A transactional sender is an address on it, such as `hello@mail.example.com`,
whose replies go to a mailbox you choose.

```ts
const domain = await shipmail.transactionalDomains.create({
  root_domain: "example.com",
  subdomain: "mail",
});
// Publish each domain.dns_records entry at your DNS host, then check until it is verified.
const checked = await shipmail.transactionalDomains.verify(domain.id);

if (checked.status === "verified") {
  const sender = await shipmail.transactionalSenders.create({
    domain_id: domain.id,
    mailbox_id: "550e8400-e29b-41d4-a716-446655440000",
    local_part: "hello",
    display_name: "Acme",
  });
  await shipmail.transactionalSenders.list({ domain_id: domain.id });
  await shipmail.transactionalSenders.update(sender.id, { state: "disabled" });
}
```

`dns_records` is empty until setup finishes; call `create` again with the same values to resume it.
Senders have no delete: turn one off with `state: "disabled"`. `transactionalDomains.delete` is
refused while senders use the domain. Then send from the sender's address with `messages.send`, or
create an SMTP credential for it.

## SMTP credentials

An SMTP credential sends as one transactional sender's address from any SMTP client, such as Supabase Auth or a framework mailer. Messages it sends count as transactional email, like `messages.send` from that sender. A sender has at most 5 credentials.

```ts
const credential = await shipmail.smtpCredentials.create({
  from: "notifications@notify.example.com",
  name: "Supabase Auth",
});
console.log(credential.host, credential.ports, credential.username, credential.password);
await shipmail.smtpCredentials.list({ from: "notifications@notify.example.com" });
await shipmail.smtpCredentials.revoke(credential.id);
```

`password` appears only in the `create` response. `create` refuses an `idempotencyKey`.

## Scheduled messages and attachments

On Node.js and Bun, `attachmentFromPath` from `shipmail/node` reads a file into an inline base64
attachment. It takes the filename from the path and the content type from the extension
(`application/octet-stream` when unknown); pass `filename` or `contentType` to override them. The
whole email can be up to 10 MB, encoding included, which leaves about 7 MB for files. Inline
attachments are the only ones a transactional sender takes. The main `shipmail` entry never imports
`node:fs`, so browser bundles stay clean.

```ts
import { attachmentFromPath } from "shipmail/node";

await shipmail.messages.send({
  mailbox_id: "mbx_...",
  to: ["customer@example.com"],
  subject: "Invoice",
  text: "Attached.",
  attachments: [
    await attachmentFromPath("./invoice.pdf"),
    await attachmentFromPath("./export", { filename: "export.csv", contentType: "text/csv" }),
  ],
});
```

`contentTypeForFilename("invoice.pdf")`, from the same entry, returns the inferred type alone.

For larger files, stage raw files up to 25 MB, then reference their opaque IDs from send or scheduled-update calls.
The older base64 `attachments` field still works, but staged IDs avoid putting file bytes in JSON.

```ts
const bytes = await Bun.file("./invoice.pdf").arrayBuffer();
const attachment = await shipmail.mailboxes.stageAttachment("mbx_...", {
  filename: "invoice.pdf",
  content_type: "application/pdf",
  data: bytes,
});

const scheduled = await shipmail.messages.send({
  mailbox_id: "mbx_...",
  to: ["customer@example.com"],
  subject: "Invoice",
  text: "Attached.",
  staged_attachment_ids: [attachment.id],
  scheduled_at: "2026-08-01T08:00:00.000Z",
});

const pending = await shipmail.scheduledMessages.list();
if (isHeldMessage(scheduled)) throw new Error("Held for review, not scheduled");
const detail = await shipmail.scheduledMessages.get(scheduled.id);
await shipmail.scheduledMessages.update(scheduled.id, {
  to: detail.to,
  subject: detail.subject,
  text: detail.text ?? "",
  staged_attachment_ids: [attachment.id],
  scheduled_at: "2026-08-02T08:00:00.000Z",
});
await shipmail.scheduledMessages.cancel(scheduled.id);
```

Staged IDs expire after 24 hours and are bound to the API key, organization, mailbox, and file
metadata that created them.

For browser-hosted components that must keep the Shipmail API key off the page, prepare a
five-minute, single-use upload URL:

```ts
const prepared = await shipmail.mailboxes.prepareStagedAttachmentUpload("mbx_...", {
  filename: "invoice.pdf",
  content_type: "application/pdf",
  size: bytes.byteLength,
  sha256: "<lowercase SHA-256 of the exact bytes>",
});

await fetch(prepared.upload_url, {
  method: "POST",
  body: bytes,
  headers: { "Content-Type": prepared.content_type },
  credentials: "omit",
  redirect: "error",
});
```

The upload succeeds only when filename, MIME type, byte size, and digest match the preparation
request. The returned upload URL is a secret and cannot be replayed after a successful upload.

## Sandbox

Create a test API key (`sm_test_...`) to simulate email without contacting real recipients. Test messages, threads, Assistant automations, webhooks, quota, suppressions, and reputation are isolated from live mode.

```ts
const testClient = new ShipmailClient("sm_test_...");

await testClient.messages.send({
  mailbox_id: "mbx_...",
  to: ["customer@example.com"],
  subject: "Sandbox test",
  text: "Not delivered",
  sandbox_outcome: "bounced",
});

await testClient.mailboxes.injectSandboxInbound("mbx_...", {
  from: "customer@example.com",
  subject: "Re: Sandbox test",
  text: "Fake inbound reply",
});
```

## Threads

```ts
const threads = await shipmail.threads.list({ mailbox_id: "mbx_..." });
const threadId = threads.data[0].id;
const thread = await shipmail.threads.get(threadId, { mailbox_id: "mbx_..." });

await shipmail.threads.reply(threadId, {
  mailbox_id: "mbx_...",
  to: ["customer@example.com"],
  text: "Thanks for your email.",
});
```

## Reply scans

Use a durable, atomically captured scan for a historical window. Creation returns a completed
snapshot; retry a `409` with bounded backoff while historical classification finishes, then follow
every opaque `next_cursor`; never parse or fabricate cursors. Scans are retained for 30 days.

```ts
const scan = await shipmail.replyScans.create({
  mailbox_ids: ["550e8400-e29b-41d4-a716-446655440000"],
  after: new Date(Date.now() - 365 * 86_400_000).toISOString(),
});
const results = await shipmail.replyScans.listResults(scan.id, { limit: 100 });
console.log(results.data);
```

## Webhooks

```ts
const webhook = await shipmail.webhooks.create({
  url: "https://example.com/webhook",
  events: ["message.received", "message.sent"],
  description: "Incoming email handler",
  // Optional. Sent as the Authorization header of every delivery. Never returned.
  authorization: "Bearer your-endpoint-key",
  // Optional. A whsec_ secret from the receiving service, such as a Grok automation.
  // Deliveries then carry webhook-id, webhook-timestamp and webhook-signature. Never returned.
  standard_webhooks_secret: "whsec_...",
});
// webhook.secret is returned only on creation. Store it now.
// webhook.has_authorization is true when an authorization value is set.
// webhook.has_standard_webhooks_secret is true when a signing secret is set.

await shipmail.webhooks.list();
await shipmail.webhooks.get("whk_...");
await shipmail.webhooks.update("whk_...", { active: false });
await shipmail.webhooks.update("whk_...", { authorization: null }); // remove the header
await shipmail.webhooks.update("whk_...", { standard_webhooks_secret: null }); // stop signing
await shipmail.webhooks.delete("whk_...");

await shipmail.webhooks.rotateSecret("whk_...");
await shipmail.webhooks.test("whk_...");
await shipmail.webhooks.listDeliveries("whk_...");
await shipmail.webhooks.getDelivery("whk_...", "dlv_...");
await shipmail.webhooks.replayDelivery("whk_...", "dlv_...", {
  idempotencyKey: "replay-dlv-123",
});
```

### Event queues

An event queue stores the same events as a webhook for you to read with your API key, so an agent
on a cron, a serverless function or a laptop needs no public URL. Delivery is at least once: dedupe
on `event_id`. Events not acknowledged within 30 days are deleted.

```typescript
const queue = await shipmail.eventQueues.create({ events: ["message.received"] });

let page;
do {
  page = await shipmail.eventQueues.listEvents(queue.id, { limit: 100 });
  for (const event of page.data) {
    // handle event, skipping event_id values already handled
  }
  if (page.data.length > 0) {
    await shipmail.eventQueues.ack(
      queue.id,
      page.data.map((event) => event.event_id),
    );
  }
} while (page.has_more);

await shipmail.eventQueues.list();
await shipmail.eventQueues.get(queue.id);
await shipmail.eventQueues.delete(queue.id);
```

Supported event types:

```
message.received
message.sent
message.delayed
message.delivered
message.bounced
message.complained
mailbox.rule_matched
domain.verified
domain.verification_failed
domain.degraded
org.reputation_warning   (deprecated, no longer sent)
org.sending_throttled
org.sending_suspended
org.reputation_recovered
reply.overdue
conversation.needs_action
conversation.reply_target_at_risk
conversation.reply_target_missed
calendar.event_starting
calendar.event_started
calendar.event_ended
calendar.event_created
calendar.event_updated
calendar.event_cancelled
calendar.rsvp_updated
booking.created
subscriber.added
newsletter.sent
newsletter.recipient.bounced
newsletter.recipient.complained
newsletter.recipient.unsubscribed
draft.reviewed
```

## Suppressions

```ts
await shipmail.suppressions.create({ email: "user@example.com" }); // scope defaults to "all"
await shipmail.suppressions.create({ email: "user@example.com", scope: "marketing" });
await shipmail.suppressions.list({ limit: 25 });
await shipmail.suppressions.list({ scope: "marketing" }); // newsletter complaints only
await shipmail.suppressions.list({ reason: "unsubscribe" }); // newsletter opt-outs only
// One exact address. A key limited to some mailboxes, domains or audiences must pass it, and
// cannot remove suppressions.
await shipmail.suppressions.list({ email: "user@example.com" });
await shipmail.suppressions.remove("user@example.com");
// Up to 500 at once: one result per address (removed, not_found, skipped_consent_opt_out, failed).
await shipmail.suppressions.removeBatch({ emails: ["a@example.com", "b@example.com"] });
// Lift a newsletter opt-out once the reader opted in again, even with no audience membership.
await shipmail.suppressions.resubscribe("reader@example.com", {
  consent_source: "Replied to ask to rejoin",
});
```

The list holds newsletter opt-outs too, with `source: "newsletter_optout"`, `reason: "unsubscribe"`,
`newsletter_id` and `test_send`. `remove` deletes only a bounce, complaint or manual suppression,
never an opt-out. It resolves to `undefined`, or to a `suppression_removal` object when an opt-out
still blocks newsletters. When the address has only an opt-out it throws `ConflictError` whose
`details[0].code` is `consent_opt_out`: lift it with `resubscribe` instead.

Auto-paginate:

```ts
for await (const item of shipmail.suppressions.listAutoPaginating({ limit: 100 })) {
  console.log(item.email_address, item.reason);
}
```

## Audiences

```ts
const audience = await shipmail.audiences.create({
  name: "Newsletter",
  consent_source: "Website signup form",
});

await shipmail.audiences.subscribers.add(audience.id, {
  email_address: "jane@example.com",
  merge_fields: { plan: "pro" },
});

await shipmail.audiences.feeds.update(audience.id, {
  enabled: true,
  title: "Release notes",
  canonical_url: "https://example.com/feed.xml",
  entry_limit: 25,
});
// Graceful migration: the current URL redirects to the replacement.
await shipmail.audiences.feeds.rotate(audience.id);
// Leaked URL: immediately invalidate both current and previous URLs.
await shipmail.audiences.feeds.revoke(audience.id);
```

## Newsletters

```ts
import { readFile } from "node:fs/promises";

const senderIdentities = await shipmail.newsletters.senderIdentities.list({ limit: 25 });
const assets = await shipmail.newsletters.assets.list({ kind: "image", q: "hero", limit: 25 });
const hero = await shipmail.newsletters.assets.upload({
  filename: "hero.png",
  content_type: "image/png",
  data: await readFile("hero.png"),
});
const existingHero = await shipmail.newsletters.assets.registerFromUrl({
  url: "https://cdn.shipmail.to/newsletter-images/org_123/hero.png",
  filename: "hero.png",
});

console.log(assets.storage.used_bytes, assets.storage.limit_bytes);

const newsletter = await shipmail.newsletters.create({
  audience_id: "aud_...",
  sender_identity_id: senderIdentities.data[0].id,
  name: "July changelog",
  subject: "What shipped in July",
  preview_text: "A quick product update",
  blocks: [
    { type: "heading", level: 1, text: "July updates" },
    {
      type: "callout",
      variant: "info",
      title: "Quick note",
      body: "A <strong>short</strong> intro.",
    },
    {
      type: "paragraph",
      body: 'Read the <a href="https://example.com/launch">full announcement</a>.',
    },
    { type: "image", url: hero.url, alt: "Product screenshot" },
    { type: "image", url: existingHero.url, alt: "Existing CDN screenshot" },
    {
      type: "columns",
      ratio: "50-50",
      left: { title: "For teams", image_url: hero.url, image_fit: "natural" },
      right: { title: "For agents", image_url: existingHero.url, image_fit: "contain" },
    },
  ],
});

// The email exactly as delivered: subject, headers, footer and unsubscribe link included.
await shipmail.newsletters.preview(newsletter.id);
// As one reader would get it (also needs the audiences:read scope).
await shipmail.newsletters.preview(newsletter.id, {
  preview_as: { type: "subscriber", subscriber_id: "audmem_..." },
});

await shipmail.newsletters.sendTest(newsletter.id, {
  recipient_email: "owner@example.com",
});

await shipmail.newsletters.preflight(newsletter.id);

await shipmail.newsletters.schedule(newsletter.id, {
  scheduled_at: "2026-08-01T09:00:00.000Z",
});
```

After a send, each reader's result is listed, with a stable `reason` for every skip:

```ts
await shipmail.newsletters.recipients.list(newsletter.id, { status: "skipped" });
await shipmail.newsletters.recipients.getByEmail(newsletter.id, "reader@example.com");
```

Subscribers carry `mailable` and `not_mailable_reasons`, which say whether the organization may
send newsletters to the address now, and why not.

Newsletter test sends and schedules must pass preflight. Guardrail failures throw
`ValidationError` with the failed preflight items in `error.details`.
Preflight responses include `url_breakdown` so you can see which links, image
URLs, and video thumbnails contribute to deliverability checks.
Paragraph, quote, callout, list-item, and column bodies accept bare text or
sanitized inline HTML. Use `<p>` and `<br>` for line breaks. Allowed tags are
`a`, `b`, `br`, `code`, `em`, `i`, `p`, `s`, `span`, `strong`, and `u`. Use
`body_html` or `custom_html` for a fully custom email-safe layout.
Concurrent newsletter updates can throw `ConflictError` (409). Fetch the latest
newsletter, merge your changes, and retry the update.

## Status

```ts
const status = await shipmail.status.get();
```

## Pagination

List methods return `{ data, pagination }` with cursor-based pagination:

```ts
const page = await shipmail.domains.list({ limit: 10 });
page.data; // Domain[]
page.pagination; // { next_cursor, has_more }

if (page.pagination.has_more) {
  const next = await shipmail.domains.list({
    cursor: page.pagination.next_cursor,
    limit: 10,
  });
}
```

Cursors are opaque and operation-specific. Return them unchanged to the same operation. Inbox and
reply-queue cursors are bound to their mailbox, time window, sort, and filters; omit those filters on
later pages or repeat them exactly.

Auto-paginate over all pages:

```ts
for await (const domain of shipmail.domains.listAutoPaginating({ limit: 25 })) {
  console.log(domain.name);
}
```

`listAutoPaginating` is available on `domains`, `mailboxes`, `messages`, `templates`, `templates.listVersionsAutoPaginating`, `threads`, `webhooks`, `webhooks.listDeliveriesAutoPaginating`, `suppressions`, `members`, `bookingPages`, `bookingLinks`, `calendar.events`, `audiences`, `audiences.subscribers`, `newsletters`, `newsletters.domains`, `newsletters.senderIdentities`, and `newsletters.assets`.

## Webhook verification

Verify incoming webhook signatures without instantiating a client:

```ts
import { verifyWebhook, WebhookVerificationError } from "shipmail";

try {
  const event = await verifyWebhook(rawBody, request.headers, webhookSecret);
  event.event_type; // typed WebhookEventType union
  event.data;
} catch (err) {
  if (err instanceof WebhookVerificationError) {
    // signature mismatch, missing header, expired timestamp, etc.
  }
}
```

### Next.js Route Handler example

App Router consumes `request.text()` to get the raw body. Do not parse to JSON before verifying.

```ts
// app/api/webhooks/shipmail/route.ts
import { verifyWebhook, WebhookVerificationError } from "shipmail";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const secret = process.env.SHIPMAIL_WEBHOOK_SECRET!;

  try {
    const event = await verifyWebhook(rawBody, request.headers, secret);
    // handle event...
    return new Response("ok");
  } catch (err) {
    if (err instanceof WebhookVerificationError) {
      return new Response("invalid signature", { status: 401 });
    }
    throw err;
  }
}
```

## Per-request options

Every method accepts a final `options` argument:

```ts
type MethodOptions = {
  timeout?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  idempotencyKey?: string;
};
```

```ts
await shipmail.messages.send(params, {
  timeout: 5_000,
  headers: { "x-trace-id": traceId },
});
```

## Idempotency

Pass `idempotencyKey` on mutating calls to make them safe to retry:

```ts
await shipmail.messages.send(
  {
    mailbox_id: "mbx_...",
    to: [{ address: "user@example.com" }],
    subject: "Receipt",
    text: "Thanks for your purchase.",
  },
  { idempotencyKey: `receipt-${orderId}` },
);
```

The SDK adds the key as the `Idempotency-Key` header. Reuse the same key to retry without sending a duplicate email. Keys are scoped per API key.

## Cancellation

Pass an `AbortSignal` to cancel an in-flight request. The signal also cancels SDK-internal retries:

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 2_000);

await shipmail.messages.send(params, { signal: controller.signal });
```

## Custom fetch and proxies

Inject a custom fetch implementation for proxies, observability, or testing:

```ts
const shipmail = new ShipmailClient({
  apiKey: process.env.SHIPMAIL_API_KEY!,
  fetch: async (url, init) => {
    const start = Date.now();
    const res = await fetch(url, init);
    metrics.histogram("shipmail.fetch.duration_ms", Date.now() - start);
    return res;
  },
});
```

The custom fetch receives the same arguments as the global `fetch` and must return a `Response`.

## Errors

The SDK throws typed errors that map to HTTP responses. All inherit from `ShipmailError`:

```ts
import {
  ShipmailError,
  AuthenticationError,
  AuthorizationError,
  ValidationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  QuotaExceededError,
  InternalServerError,
  ConnectionError,
} from "shipmail";

try {
  await shipmail.messages.send(params);
} catch (err) {
  if (err instanceof ValidationError) {
    err.message;
    err.details; // field-level validation errors
  }
  if (err instanceof RateLimitError) {
    err.retryAfter; // seconds
  }
  if (err instanceof ShipmailError) {
    err.status; // HTTP status
    err.type; // error type string
    err.requestId; // include this when contacting support
    err.code; // stable refusal code when given, e.g. "external_send_requires_review"
    err.retryable;
  }
  throw err;
}
```

| Error                 | When                                                                        |
| --------------------- | --------------------------------------------------------------------------- |
| `AuthenticationError` | 401. Bad or missing API key.                                                |
| `AuthorizationError`  | 403. Key lacks permission for the resource, or `code` says why.             |
| `ValidationError`     | 400, 402, 413, 415 or 422 (`status`). See `details` for per-field errors.   |
| `NotFoundError`       | 404.                                                                        |
| `ConflictError`       | 409, or 422 for an idempotency key reused with a different body.            |
| `RateLimitError`      | 429. Read `retryAfter` (seconds) and the `code` of each entry in `details`. |
| `QuotaExceededError`  | Plan or sending quota exceeded. Read the `code` of each entry in `details`. |
| `InternalServerError` | 5xx. Eligible requests retry up to `maxRetries`.                            |
| `ConnectionError`     | Network error, timeout, or DNS failure. Eligible requests retry.            |

## Retries

The SDK retries eligible requests after connection errors, `429` responses, and retryable `5xx` errors. Automatic retries apply to `GET`, `HEAD`, and `OPTIONS`. Only POST, PATCH, and PUT mutations can retry, and they require an explicit `idempotencyKey` method option or an `Idempotency-Key` header. Reuse the same key for the same operation. DELETE requests and errors marked non-retryable are never retried.

`maxRetries` defaults to 2 (up to 3 total attempts) and must be a non-negative integer. Set it to 0 to disable retries.

Errors expose `outcomeUnknown` and `retryAfter`. If a write has an unknown outcome, check the original operation before submitting it again. Replay a supported write only with the same request and original idempotency key.

A valid `Retry-After` header, in seconds or HTTP-date format, takes precedence over the rate-limit error body's `retry_after`. Otherwise, retries use exponential backoff with jitter. If the requested delay exceeds 60 seconds, the SDK returns the error without retrying automatically; schedule any later retry after that delay.

```ts
new ShipmailClient({ apiKey, maxRetries: 0 }); // disable retries
```

Retries respect any `AbortSignal` you pass via `MethodOptions.signal`.

## Bundling

The package ships ESM and CommonJS via `exports`, with `"sideEffects": false` for tree-shaking. Importing a single resource pulls in only what it needs. The published bundle has no runtime dependencies.

## Testing

Mock by injecting a custom `fetch` at construction time:

```ts
const shipmail = new ShipmailClient({
  apiKey: "sm_live_test",
  fetch: async () =>
    new Response(JSON.stringify({ id: "msg_123", status: "queued" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
});
```

This is the recommended pattern for unit tests. No HTTP interception or mocking library required.

## License

[MIT](./LICENSE).

## Links

- [Shipmail docs](https://shipmail.to/docs)
- [Quick start](https://shipmail.to/docs/api/quick-start)
- [API reference](https://shipmail.to/docs/api)
- [TypeScript SDK guide](https://shipmail.to/docs/sdks/typescript)
- [`shipmail-mcp` (MCP server)](https://www.npmjs.com/package/shipmail-mcp)
- [Changelog](./CHANGELOG.md)
- [Source](https://github.com/shipmail-to/shipmail-node)
- [Issues](https://github.com/shipmail-to/shipmail-node/issues)
