# Changelog

## 0.6.18 (2026-12-26)


### Features

* control newsletter websites, domains and authors, get preview pictures of emails and websites, and use new newsletter sections
* edit API drafts on mobile, respect Trash and set signatures per draft
* expose per-page Zoom recording and summaries through the booking API

## 0.6.17 (2026-12-22)


### Features

* invite teammates to bookings, reschedules and cancellations
* prefill personal booking links, track reports and create Google Meet links for calendar events

## 0.6.16 (2026-12-21)


### Features

* duplicate booking pages and expose end dates and redirects in the API

## 0.6.15 (2026-12-19)


### Features

* **api:** let senders mark verification codes in email
* **api:** support retroactive track_reply on thread PATCH and rename FR Snoozed to Reportés


### Bug Fixes

* **security:** close the gaps found by the security assessment

## 0.6.14 (2026-12-11)


### Features

* **api:** expose subscribed calendars in the calendar API
* **flows:** start a flow from one signup page with signup sources
* **import:** keep fetching new mail from the old account
* **newsletters, api:** delivery reasons in reports, flow field actions, cleanup for older audiences, member API keys
* **newsletters:** show issue topics as Atom categories and set them through the API
* **scheduled:** cancel a scheduled follow-up when the recipient replies first

## 0.6.13 (2026-12-02)


### Features

* Shipmail Raycast extension, verification_code and GET /organizations


### Bug Fixes

* **sdk:** keep the public SDK packages free of the private contract package

## 0.6.12 (2026-12-01)


### Features

* **bookings:** guest cancellations, booking history API, multiple reminders and email fixes
* **newsletters:** Design tab, design API and docs
* **team:** invite colleagues by their work address

## 0.6.11 (2026-11-30)


### Features

* **access:** Manage only for agencies
* **api:** assign a conversation to a teammate from the API, SDKs, CLI and MCP
* **api:** hold an API key's email to outside addresses for review
* **api:** outreach loop, mailbox aliases API, auto-reply contacts and per-audience unsubscribes
* **booking:** embeddable, themed booking pages; unread filter; attach by path
* **booking:** let booking pages require booker email verification
* **booking:** several lengths, weekly hours with overrides and caps, reminder and follow-up emails
* **calendar:** search events on the web, in the API and in the Assistant
* **forwarding:** skip bounces and automatic replies per destination
* free email verifier page and a dry run for the subscribers batch
* **inbox:** preview draft attachments, quote history and follow-ups in reply drafts
* **inbox:** Send and archive (Shift+Cmd+Enter), across web, API, SDKs, CLI and MCP
* **mailboxes:** forward from inbox rules; update the Outlook DMARC post
* **mcp:** answer how-to questions from Shipmail docs with a link
* **newsletter:** flows, a timeline editor for branching email paths
* **newsletters:** audience defaults for Publish to, UTM tags and feed title link
* **newsletters:** gentler list cleanup: keep checks, skip the last-chance email, tracking default per audience
* **newsletters:** welcome branches on clicks, popup signup forms, pacing per provider


### Bug Fixes

* **api:** booking branding API, reply attachments, staged content types
* **api:** make outage retry guidance safe for writes
* **calendar:** let a repeat end, and refuse a repeating event that outlasts its repeat
* per-audience consent on resubscribe, unsubscribe scope, German out-of-office, DPA update

## 0.6.10 (2026-11-10)


### Features

* **api:** organization time zone and AI settings, draft files, raw messages, automation diagnostics
* **drafts:** let the approver edit a draft on its review page, and let agents correct new drafts
* **newsletters:** add a consent-gated Meta Pixel and editable confirmation and last-chance wording
* **newsletters:** events with RSVPs, and clearer import consent
* **newsletters:** simpler publishing settings and a separate View in browser link
* **transactional:** set up sending subdomains and senders over the API, SDKs, CLI and MCP


### Bug Fixes

* **api:** accept time offsets, read a booking page's slots, set up newsletters by API
* **newsletters:** preview as sent, visible opt-outs and per-recipient results

## 0.6.9 (2026-11-04)


### Features

* **api:** add a signed-in review link to approve and send one draft
* **api:** let agents without a public URL fetch webhook events from a queue

## 0.6.8 (2026-11-03)


### Features

* **api:** let API and MCP sends add the mailbox's shared signature
* **api:** manage saved groups from the API, SDKs, CLI and MCP, and fix subscriber paging
* **calendar:** agents answer and send calendar invitations through the API
* **customers:** tag customers and filter the list by tag
* **newsletters:** resend the confirmation email to pending subscribers
* reply times and customers
* **ses:** three SES tenants per organization, so a complaint stops only its own kind of email
* **transactional:** SMTP credentials for transactional senders
* **usage:** transactional usage ledger in shadow mode, and a 10 MB send limit

## 0.6.7 (2026-10-27)


### Features

* act on AgentMail's Claude reply findings
* **agents:** invite colleagues over the API and limit agent connections to mailboxes

## 0.6.6 (2026-10-25)


### Bug Fixes

* **sdk:** link each package to its public source repository

## 0.6.5 (2026-10-23)


### Features

* add scoped agent mail review and reliable reply workflows
* **api:** one-off booking links in the API, SDKs, CLI and MCP
* **billing:** let trials test every feature with clear limits
* composer code formatting, paragraph spacing and the reply-draft lifecycle API
* domain health API, MCP tool and shareable health reports
* **newsletters:** reader engagement: tiers, engaged first, send to more, list cleanup, subject tests
* **newsletters:** summary email, subscriber page, issue timing and where an issue goes
* **newsletters:** website settings polish, and call a send a newsletter in the app and a post on the website
* **newsletters:** welcome sequences, newsletter websites, webmail button and Markdown input


### Bug Fixes

* **sending:** suppression scopes, expiring soft-bounce pauses, signup bot protection

## 0.6.4 (2026-10-14)


### Features

* inbox search filters and webhook sender allowlist for agents
* **newsletters:** link analytics for email and the Atom feed
* reply_text and sender authentication for agents

## 0.6.3 (2026-10-10)


### Features

* **webhooks:** authenticate deliveries with an Authorization header or a Standard Webhooks secret

## 0.6.2 (2026-10-06)


### Features

* **agents:** hand Shipmail setup to an agent, owner pays
* **cli:** sign in with shipmail login
* forward mail for a selected alias

## 0.6.1 (2026-10-03)


### Features

* **api:** member roles and mailbox access in the API, SDKs, CLI and MCP (R3b-3)
* **calendar:** add reliable multi-calendar scheduling workspace
* **newsletters:** optional open and click tracking, clearer import drop zone

## 0.6.0 (2026-10-01)


### ⚠ BREAKING CHANGES

* remove the partner program

### Code Refactoring

* remove the partner program

## 0.5.4 (2026-09-28)


### Bug Fixes

* package security and drift fixes from the audit

## 0.5.3 (2026-09-24)


### Features

* **api:** save new-message drafts from the API and MCP

## 0.5.2 (2026-09-12)


### Bug Fixes

* **api:** accept RFC 5322 name-addr in the send from field

## 0.5.1 (2026-09-11)


### Features

* **api:** add conversation_id and deprecate thread_id

## 0.5.0 (2026-09-03)




### Features

* **dashboard:** polish UX and add developer workspace

## 0.4.15 (2026-08-31)


### Features

* **mailboxes:** add sender-filtered forwarding

## 0.4.14 (2026-08-20)


### Features

* **mailboxes:** add mailbox delivery routing

## 0.4.13 (2026-08-19)


### Features

* **inbox:** recover away conversations and expose members over the API

## 0.4.12 (2026-08-15)


### Features

* retain and restore uploaded import sources


### Bug Fixes

* retain and resume uploaded imports

## 0.4.11 (2026-08-10)


### Bug Fixes

* **newsletters:** restore production media uploads

## 0.4.10 (2026-08-08)


### Features

* **newsletters:** accept inline HTML in block prose

## 0.4.9 (2026-08-04)


### Features

* **mobile:** add and harden Phase 0 foundation

## 0.4.8 (2026-08-03)


### Features

* **calendar:** localize invitation emails

## 0.4.7 (2026-08-02)


### Features

* **api:** add public automations API

## 0.4.6 (2026-07-30)


### Features

* **status:** launch independent Cloudflare status platform

## 0.4.5 (2026-07-29)


### Features

* **api:** add message analytics sync endpoint

## 0.4.4 (2026-07-29)


### Features

* **sdk:** support multiple newsletter sender identities

## 0.4.3 (2026-07-29)


### Features

* **api:** expose feed canonical URL and entry limit

## 0.4.2 (2026-07-28)


### Features

* **newsletters:** add safe feed token lifecycle

## 0.4.1 (2026-07-27)


### Features

* **newsletters:** plain styling mode and code-view round-trip fixes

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

## 0.2.2 (2026-07-20)


### Features

* **api:** add agent-safe reply queue workflows

## 0.2.1 (2026-07-19)


### Features

* **newsletters:** add team collaboration

## 0.2.0 (2026-07-16)




### Features

* **partner:** complete embedded mailbox credentials

## 0.1.10 (2026-07-14)


### Features

* **api:** expose conferencing_provider on booking pages
* **partner:** add invite-only reseller beta

## 0.1.9 (2026-07-13)


### Features

* add api mailbox infrastructure foundations
* **api:** automate domain and mailbox provisioning
* **mailboxes:** add verified forwarding and partner pilot

## 0.1.8 (2026-07-12)


### Features

* **calendar:** complete launch follow-ups
* **webhooks:** add the `replay-delivery` command
* **sandbox:** add synthetic send outcomes and fake inbound messages
* **mailboxes:** add `suspend` and `resume` commands

## 0.1.7 (2026-07-07)


### Features

* calendar — events, invites, booking links, API, conferencing

## 0.1.6 (2026-07-06)


### Features

* add newsletter audience resubscribe

## 0.1.5 (2026-07-05)


### Features

* **newsletters:** full-page block editor with blocks-first API

## 0.1.4 (2026-07-02)


### Features

* programmatic audience sync for broadcasts (API, SDK, MCP, CLI)

## 0.1.3 (2026-05-17)


### Features

* SEO metadata, comparison tables, and Shipmail brand consistency

## 0.1.2 (2026-05-15)


### Features

* email client setup, launch checklist, CLI, and onboarding fixes


### Bug Fixes

* CLI base URL handling and hardcoded mail host

## 0.1.1 (2026-05-15)


### Bug Fixes

* run from npm bin symlink

## 0.1.0 (2026-05-15)

Initial release of the Shipmail CLI.
