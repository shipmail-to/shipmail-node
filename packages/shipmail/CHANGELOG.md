# Changelog

## 0.6.22 (2026-12-26)


### Features

* add the messages:delete scope, which permanent deletion of a message now needs

## 0.6.21 (2026-12-26)


### Features

* control newsletter websites, domains and authors, get preview pictures of emails and websites, and use new newsletter sections
* edit API drafts on mobile, respect Trash and set signatures per draft
* expose per-page Zoom recording and summaries through the booking API

## 0.6.20 (2026-12-22)


### Features

* invite teammates to bookings, reschedules and cancellations
* prefill personal booking links, track reports and create Google Meet links for calendar events

## 0.6.19 (2026-12-21)


### Features

* duplicate booking pages and expose end dates and redirects in the API

## 0.6.18 (2026-12-20)


### Features

* **sdk:** include Team Files in the TypeScript SDK

## 0.6.17 (2026-12-19)


### Features

* **api:** let senders mark verification codes in email
* **api:** support retroactive track_reply on thread PATCH and rename FR Snoozed to Reportés


### Bug Fixes

* **security:** close the gaps found by the security assessment

## 0.6.16 (2026-12-11)


### Features

* **billing:** sell newsletter send tiers alone or beside a mailbox plan

## 0.6.15 (2026-12-11)


### Features

* **api:** expose subscribed calendars in the calendar API
* **flows:** start a flow from one signup page with signup sources
* **import:** keep fetching new mail from the old account
* **newsletters, api:** delivery reasons in reports, flow field actions, cleanup for older audiences, member API keys
* **newsletters:** show issue topics as Atom categories and set them through the API
* **scheduled:** cancel a scheduled follow-up when the recipient replies first


### Bug Fixes

* **raycast:** clearer permission errors, readable messages, first-party consent
* send calendar and booking emails in the account's and visitor's language

## 0.6.14 (2026-12-02)


### Features

* Shipmail Raycast extension, verification_code and GET /organizations


### Bug Fixes

* **sdk:** keep the public SDK packages free of the private contract package

## 0.6.13 (2026-12-01)


### Features

* **bookings:** guest cancellations, booking history API, multiple reminders and email fixes
* **newsletters:** Design tab, design API and docs
* **team:** invite colleagues by their work address

## 0.6.12 (2026-11-30)


### Features

* **access:** Manage only for agencies
* **api:** assign a conversation to a teammate from the API, SDKs, CLI and MCP
* **api:** hold an API key's email to outside addresses for review
* **api:** outreach loop, mailbox aliases API, auto-reply contacts and per-audience unsubscribes
* **api:** report feed clicks on the newsletter object
* **booking:** embeddable, themed booking pages; unread filter; attach by path
* **booking:** let booking pages require booker email verification
* **booking:** several lengths, weekly hours with overrides and caps, reminder and follow-up emails
* **calendar:** search events on the web, in the API and in the Assistant
* **forwarding:** skip bounces and automatic replies per destination
* free email verifier page and a dry run for the subscribers batch
* **inbox:** follow conversations alongside the assignee
* **inbox:** preview draft attachments, quote history and follow-ups in reply drafts
* **inbox:** Send and archive (Shift+Cmd+Enter), across web, API, SDKs, CLI and MCP
* **mailboxes:** forward from inbox rules; update the Outlook DMARC post
* **mcp:** answer how-to questions from Shipmail docs with a link
* **newsletter:** flows, a timeline editor for branching email paths
* **newsletters:** audience defaults for Publish to, UTM tags and feed title link
* **newsletters:** gentler list cleanup: keep checks, skip the last-chance email, tracking default per audience
* **newsletters:** Split by clicks fork in welcome sequences, popup polish
* **newsletters:** welcome branches on clicks, popup signup forms, pacing per provider
* **sending:** one trial limit, plan limit from day one, per-recipient bounce rules
* **suppressions:** keep a soft-bounce pause beside a later block
* **transactional:** keep a Reply-To the app sets


### Bug Fixes

* **api:** booking branding API, reply attachments, staged content types
* **api:** make outage retry guidance safe for writes
* **assistant:** automation drafts only when a reply is due, to the right people
* **calendar:** let a repeat end, and refuse a repeating event that outlasts its repeat
* per-audience consent on resubscribe, unsubscribe scope, German out-of-office, DPA update
* **sending:** mail a person writes ignores soft-bounce pauses; name suppressed recipients

## 0.6.11 (2026-11-10)


### Features

* **api:** organization time zone and AI settings, draft files, raw messages, automation diagnostics
* **drafts:** let the approver edit a draft on its review page, and let agents correct new drafts
* leaked key revocation, inbound category, website dark colors and issue authors
* **newsletters:** add a consent-gated Meta Pixel and editable confirmation and last-chance wording
* **newsletters:** events with RSVPs, and clearer import consent
* **newsletters:** simpler publishing settings and a separate View in browser link
* **transactional:** set up sending subdomains and senders over the API, SDKs, CLI and MCP


### Bug Fixes

* **api:** accept time offsets, read a booking page's slots, set up newsletters by API
* **newsletters:** preview as sent, visible opt-outs and per-recipient results

## 0.6.10 (2026-11-04)


### Features

* **api:** add a signed-in review link to approve and send one draft
* **api:** let agents without a public URL fetch webhook events from a queue

## 0.6.9 (2026-11-03)


### Features

* **api:** let API and MCP sends add the mailbox's shared signature
* **api:** manage saved groups from the API, SDKs, CLI and MCP, and fix subscriber paging
* **calendar:** agents answer and send calendar invitations through the API
* **calendar:** webhooks for calendar changes, RSVPs, starts and ends
* **customers:** tag customers and filter the list by tag
* **newsletters:** resend the confirmation email to pending subscribers
* **newsletters:** show a block only to some readers, or only in email or on the website
* reply times and customers
* **ses:** three SES tenants per organization, so a complaint stops only its own kind of email
* **transactional:** SMTP credentials for transactional senders
* **usage:** transactional usage ledger in shadow mode, and a 10 MB send limit

## 0.6.8 (2026-10-27)


### Features

* act on AgentMail's Claude reply findings
* **agents:** invite colleagues over the API and limit agent connections to mailboxes

## 0.6.7 (2026-10-25)


### Bug Fixes

* **sdk:** link each package to its public source repository

## 0.6.6 (2026-10-23)


### Features

* add scoped agent mail review and reliable reply workflows
* **api:** one-off booking links in the API, SDKs, CLI and MCP
* **billing:** let trials test every feature with clear limits
* composer code formatting, paragraph spacing and the reply-draft lifecycle API
* domain health API, MCP tool and shareable health reports
* **newsletters:** AI content check with human review, and subscriber domain re-check
* **newsletters:** reader engagement: tiers, engaged first, send to more, list cleanup, subject tests
* **newsletters:** summary email, subscriber page, issue timing and where an issue goes
* **newsletters:** website settings polish, and call a send a newsletter in the app and a post on the website
* **newsletters:** welcome sequences, newsletter websites, webmail button and Markdown input
* **webhooks:** authenticate mail a Shipmail mailbox sent, matched to its send record


### Bug Fixes

* **sending:** suppression scopes, expiring soft-bounce pauses, signup bot protection

## 0.6.5 (2026-10-14)


### Features

* act on AgentMail's agent eval findings
* inbox search filters and webhook sender allowlist for agents
* **newsletters:** link analytics for email and the Atom feed
* reply_text and sender authentication for agents

## 0.6.4 (2026-10-10)


### Features

* **rules:** run rules on the inbox, Recipient contains, keep typed values
* **webhooks:** authenticate deliveries with an Authorization header or a Standard Webhooks secret
* **webhooks:** message.delayed for deferred deliveries

## 0.6.3 (2026-10-06)


### Features

* **agents:** hand Shipmail setup to an agent, owner pays
* forward mail for a selected alias

## 0.6.2 (2026-10-03)


### Features

* **api:** member roles and mailbox access in the API, SDKs, CLI and MCP (R3b-3)
* **calendar:** add reliable multi-calendar scheduling workspace
* **newsletters:** optional open and click tracking, clearer import drop zone

## 0.6.1 (2026-10-01)


### Features

* **events:** subscriber added and newsletter sent

## 0.6.0 (2026-10-01)


### ⚠ BREAKING CHANGES

* remove the partner program

### Features

* **events:** reply overdue, needs action, event starting and booking created
* **scheduled-send:** cutover tooling, legacy import, operator resolution and draft revisions (step 4b-2)


### Code Refactoring

* remove the partner program

## 0.5.10 (2026-09-28)


### Features

* **admin:** abuse cases with lock, clear and terminate
* **webhooks:** limit a webhook to specific mailboxes or domains

## 0.5.9 (2026-09-26)


### Features

* **newsletters:** add image alignment controls

## 0.5.8 (2026-09-24)


### Features

* **api:** save new-message drafts from the API and MCP

## 0.5.7 (2026-09-24)


### Documentation

* **sdk:** explain transactional senders in the from field

## 0.5.6 (2026-09-12)


### Bug Fixes

* **api:** accept RFC 5322 name-addr in the send from field

## 0.5.5 (2026-09-11)


### Bug Fixes

* **import:** skip a source folder the server refuses instead of failing the import

## 0.5.4 (2026-09-11)


### Features

* **api:** export completion webhooks and per-mailbox export quota

## 0.5.3 (2026-09-11)


### Features

* **api:** add conversation_id and deprecate thread_id

## 0.5.2 (2026-09-04)


### Features

* **newsletters:** add self-service migration center

## 0.5.1 (2026-09-04)


### Bug Fixes

* **newsletters:** load media with unlimited storage

## 0.5.0 (2026-09-03)




### Features

* **dashboard:** polish UX and add developer workspace

## 0.4.24 (2026-08-31)


### Features

* **mailboxes:** add sender-filtered forwarding

## 0.4.23 (2026-08-20)


### Features

* **mailboxes:** add mailbox delivery routing

## 0.4.22 (2026-08-19)


### Features

* **inbox:** recover away conversations and expose members over the API
* **webhooks:** emit member.away_updated

## 0.4.21 (2026-08-17)


### Bug Fixes

* **newsletters:** allow deleting domains used by history

## 0.4.20 (2026-08-15)


### Features

* retain and restore uploaded import sources


### Bug Fixes

* retain and resume uploaded imports

## 0.4.19 (2026-08-12)


### Bug Fixes

* **import:** resume interrupted multipart uploads

## 0.4.18 (2026-08-11)


### Bug Fixes

* **imports:** stabilize large browser uploads

## 0.4.17 (2026-08-10)


### Bug Fixes

* **newsletters:** restore production media uploads

## 0.4.16 (2026-08-08)


### Features

* **newsletters:** accept inline HTML in block prose
* **newsletters:** add secure MCP media uploads

## 0.4.15 (2026-08-03)


### Features

* **calendar:** localize invitation emails

## 0.4.14 (2026-08-02)


### Features

* **api:** add public automations API

## 0.4.13 (2026-07-30)


### Features

* **status:** launch independent Cloudflare status platform

## 0.4.12 (2026-07-29)


### Bug Fixes

* **mcp:** start the server when capabilities cannot be fetched

## 0.4.11 (2026-07-29)


### Features

* **api:** expose inbound authentication results to clients

## 0.4.10 (2026-07-29)


### Features

* **api:** add message analytics sync endpoint

## 0.4.9 (2026-07-29)


### Features

* **sdk:** support multiple newsletter sender identities

## 0.4.8 (2026-07-29)


### Bug Fixes

* **assistant:** smarter reply triage, remove unused needs_reply webhook

## 0.4.7 (2026-07-29)


### Features

* **api:** expose feed canonical URL and entry limit

## 0.4.6 (2026-07-28)


### Features

* **newsletters:** add safe feed token lifecycle

## 0.4.5 (2026-07-27)


### Features

* **newsletters:** publish an audience as an opt-in Atom feed

## 0.4.4 (2026-07-27)


### Features

* **newsletters:** plain styling mode and code-view round-trip fixes

## 0.4.3 (2026-07-27)


### Features

* **assistant:** manage inbox rules by name and expose rule disposition in the API

## 0.4.2 (2026-07-25)


### Bug Fixes

* **sdk:** drop bun export conditions that point at unpublished source

## 0.4.1 (2026-07-25)


### Bug Fixes

* **sdk:** correct shipmail/api-key-scopes export map

## 0.4.0 (2026-07-25)


### ⚠ BREAKING CHANGES

* **mcp:** add capability-complete connector controls

### Features

* **mcp:** add capability-complete connector controls

## 0.3.0 (2026-07-23)


### ⚠ BREAKING CHANGES

* **assistant:** replace Agent OS with admin-only AI assistant

### Features

* **assistant:** replace Agent OS with admin-only AI assistant

## 0.2.3 (2026-07-20)


### Features

* **api:** add agent-safe reply queue workflows

## 0.2.2 (2026-07-19)


### Features

* **newsletters:** add team collaboration

## 0.2.1 (2026-07-17)


### Features

* **import:** add Infomaniak, OVHcloud, and Gandi migrations

## 0.2.0 (2026-07-16)




### Features

* **partner:** complete embedded mailbox credentials

## 0.1.33 (2026-07-14)


### Features

* **api:** expose conferencing_provider on booking pages
* **partner:** add invite-only reseller beta

## 0.1.32 (2026-07-13)


### Features

* add api mailbox infrastructure foundations
* **api:** automate domain and mailbox provisioning
* **mailboxes:** add verified forwarding and partner pilot

## 0.1.31 (2026-07-12)


### Features

* **calendar:** complete launch follow-ups
* **webhooks:** add delivery detail and failed-delivery replay
* **sandbox:** add isolated test sends, synthetic outcomes, and fake inbound messages
* **mailboxes:** add suspend and resume methods with independent suspension reasons

## 0.1.30 (2026-07-07)


### Features

* calendar — events, invites, booking links, API, conferencing

## 0.1.29 (2026-07-06)


### Features

* add newsletter audience resubscribe

## 0.1.28 (2026-07-06)


### Bug Fixes

* **newsletters:** tune URL policy for media-rich sends

## 0.1.27 (2026-07-05)


### Features

* **newsletters:** block insert seams, hover-reachable rail, and button alignment

## 0.1.26 (2026-07-05)


### Features

* **newsletters:** full-page block editor with blocks-first API

## 0.1.25 (2026-07-03)


### Features

* **newsletters:** add API and SDK support

## 0.1.24 (2026-07-02)


### Features

* programmatic audience sync for broadcasts (API, SDK, MCP, CLI)

## 0.1.23 (2026-06-14)


### Bug Fixes

* expose inbox message bodies in API

## 0.1.22 (2026-06-13)


### Features

* mailbox import from Gmail, Outlook, and any IMAP provider

## 0.1.21 (2026-05-15)


### Bug Fixes

* **billing:** atomic trial activation + 24h DNS reminder

## 0.1.20 (2026-05-09)


### Features

* add Shipmail MCP server package

## 0.1.19 (2026-03-25)


### Bug Fixes

* sync SDK types and OpenAPI spec with actual API responses

## 0.1.18 (2026-03-17)


### Features

* add attachment support to API send endpoint

## 0.1.17 (2026-03-15)


### Features

* direct domain purchase via PaymentIntent
* improve API developer experience

## 0.1.16 (2026-03-14)


### Features

* auto-reply / out-of-office vacation responder

## 0.1.15 (2026-03-14)


### Features

* Python SDK with sync and async clients

## 0.1.14 (2026-03-14)


### Features

* anti-spam, deliverability, and domain reputation protection

## 0.1.13 (2026-03-13)


### Bug Fixes

* comprehensive codebase review findings

## 0.1.12 (2026-03-10)


### Reverts

* switch domain registration back to Name.com from Dynadot

## 0.1.11 (2026-03-09)


### Features

* migrate domain registration from Name.com to Dynadot

## 0.1.10 (2026-03-08)


### Features

* reduce DNS records to 3 and add custom MAIL FROM

## 0.1.9 (2026-03-07)


### Bug Fixes

* apply review-driven performance and UX improvements

## 0.1.8 (2026-03-06)


### Features

* add domain registration via Name.com

## 0.1.7 (2026-03-05)


### Features

* enforce pricing tier quotas

## 0.1.6 (2026-03-05)


### Features

* comprehensive API, SDK, and documentation improvements

## 0.1.5 (2026-03-04)


### Features

* **shipmail:** add email-api keyword

## 0.1.4 (2026-03-04)


### Features

* **shipmail:** update package description

## 0.1.3 (2026-03-04)


### Features

* **shipmail:** mention runtime compatibility in README

## 0.1.2 (2026-03-04)


### Bug Fixes

* sync version.ts and add release-please annotation
* sync version.ts with package.json and add release-please annotation

## 0.1.1 (2026-03-04)

### Features

- add TypeScript SDK package
- add TypeScript SDK package
