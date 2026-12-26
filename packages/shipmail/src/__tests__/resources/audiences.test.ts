import { describe, expect, test } from "bun:test";

import { ShipmailClient } from "../../client.js";
import type { Audience, AudienceFeed, Subscriber } from "../../types/audience.js";
import type { PaginatedResponse } from "../../types/common.js";
import { newsletterDesignFixture } from "../fixtures/newsletter-design.js";

function createClient(
  handler: (input: string | URL | Request, init?: RequestInit) => Response | Promise<Response>,
): ShipmailClient {
  return new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    fetch: handler as typeof fetch,
    maxRetries: 0,
  });
}

const mockAudience: Audience = {
  object: "audience",
  id: "aud_123",
  name: "Newsletter",
  description: null,
  member_count: 0,
  subscribed_count: 0,
  consent_source: "Signup form",
  feed_enabled: false,
  feed_url: null,
  view_in_browser_default: true,
  publish_target_default: "email_and_website",
  add_utm_tags_default: false,
  feed_entry_url_default: null,
  track_engagement_default: false,
  cleanup_enabled: true,
  cleanup_ignored_issues: 6,
  cleanup_inactive_days: 180,
  cleanup_send_last_chance: true,
  confirmation_email_copy: null,
  last_chance_email_copy: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const mockSubscriber: Subscriber = {
  object: "subscriber",
  id: "audmem_1",
  audience_id: "aud_123",
  email_address: "a@shipmail.to",
  display_name: null,
  status: "subscribed",
  mailable: true,
  not_mailable_reasons: [],
  merge_fields: {},
  consent_source: "Signup form",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const mockFeed: AudienceFeed = {
  object: "audience_feed",
  audience_id: "aud_123",
  enabled: true,
  title: "Release notes",
  subtitle: null,
  site_url: "https://example.com/",
  canonical_url: "https://example.com/feed.xml",
  author_name: null,
  icon_url: null,
  entry_limit: 25,
  url: "https://shipmail.to/f/audfeed_test/feed.xml",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("Audiences", () => {
  test("create sends POST /audiences with body", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences");
      expect(JSON.parse(init?.body as string)).toEqual({
        name: "Newsletter",
        consent_source: "Signup form",
      });
      return Response.json(mockAudience);
    });

    const audience = await client.audiences.create({
      name: "Newsletter",
      consent_source: "Signup form",
    });
    expect(audience.id).toBe("aud_123");
  });

  test("list sends GET /audiences", async () => {
    const response: PaginatedResponse<Audience> = {
      data: [mockAudience],
      pagination: { next_cursor: null, has_more: false },
    };
    const client = createClient((input, init) => {
      expect(init?.method).toBe("GET");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences");
      return Response.json(response);
    });

    const result = await client.audiences.list();
    expect(result.data[0]?.id).toBe("aud_123");
  });

  test("update sends PATCH /audiences/:id", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("PATCH");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123");
      expect(JSON.parse(init?.body as string)).toEqual({ name: "Renamed" });
      return Response.json({ ...mockAudience, name: "Renamed" });
    });

    const audience = await client.audiences.update("aud_123", { name: "Renamed" });
    expect(audience.name).toBe("Renamed");
  });

  test("update sends the publishing defaults", async () => {
    const defaults = {
      publish_target_default: "website",
      add_utm_tags_default: true,
      feed_entry_url_default: "https://example.com/blog",
    } as const;
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual(defaults);
      return Response.json({ ...mockAudience, ...defaults });
    });

    const audience = await client.audiences.update("aud_123", defaults);
    expect(audience.publish_target_default).toBe("website");
    expect(audience.add_utm_tags_default).toBe(true);
    expect(audience.feed_entry_url_default).toBe("https://example.com/blog");
  });

  test("update sends track_engagement_default and cleanup_send_last_chance", async () => {
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual({
        track_engagement_default: true,
        cleanup_send_last_chance: false,
      });
      return Response.json({
        ...mockAudience,
        track_engagement_default: true,
        cleanup_send_last_chance: false,
      });
    });

    const audience = await client.audiences.update("aud_123", {
      track_engagement_default: true,
      cleanup_send_last_chance: false,
    });
    expect(audience.track_engagement_default).toBe(true);
    expect(audience.cleanup_send_last_chance).toBe(false);
  });

  test("update sends email wording and an explicit null that clears it", async () => {
    const confirmation = {
      fr: { subject: "Confirmez votre inscription", message: "Un clic et c'est fait." },
    };
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual({
        confirmation_email_copy: confirmation,
        last_chance_email_copy: null,
      });
      return Response.json({ ...mockAudience, confirmation_email_copy: confirmation });
    });

    const audience = await client.audiences.update("aud_123", {
      confirmation_email_copy: confirmation,
      last_chance_email_copy: null,
    });
    expect(audience.confirmation_email_copy?.fr?.subject).toBe("Confirmez votre inscription");
    expect(audience.last_chance_email_copy).toBeNull();
  });

  test("delete sends DELETE /audiences/:id and returns void", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("DELETE");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123");
      return new Response(null, { status: 204 });
    });

    expect(await client.audiences.delete("aud_123")).toBeUndefined();
  });
});

describe("Audiences.feeds", () => {
  test("get returns the complete stored feed settings", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("GET");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/feed");
      return Response.json(mockFeed);
    });

    const feed = await client.audiences.feeds.get("aud_123");
    expect(feed.canonical_url).toBe("https://example.com/feed.xml");
    expect(feed.entry_limit).toBe(25);
  });

  test("update sends canonical_url and entry_limit including explicit nulls", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("PATCH");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/feed");
      expect(JSON.parse(String(init?.body))).toEqual({
        canonical_url: null,
        entry_limit: null,
      });
      return Response.json({ ...mockFeed, canonical_url: null, entry_limit: null });
    });

    const feed = await client.audiences.feeds.update("aud_123", {
      canonical_url: null,
      entry_limit: null,
    });
    expect(feed.canonical_url).toBeNull();
    expect(feed.entry_limit).toBeNull();
  });
});

describe("Audiences.subscribers", () => {
  test("add sends POST /audiences/:id/subscribers and returns an outcome", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/subscribers");
      expect(JSON.parse(init?.body as string)).toEqual({ email_address: "a@shipmail.to" });
      return Response.json({ email_address: "a@shipmail.to", outcome: "created" });
    });

    const result = await client.audiences.subscribers.add("aud_123", {
      email_address: "a@shipmail.to",
    });
    expect(result.outcome).toBe("created");
  });

  test("get returns why a subscriber cannot receive newsletters", async () => {
    const response: Subscriber = {
      ...mockSubscriber,
      mailable: false,
      not_mailable_reasons: [
        {
          reason: "unsubscribed",
          source: "newsletter_optout",
          created_at: "2026-01-02T00:00:00Z",
          newsletter_id: "nws_123",
          test_send: true,
        },
        {
          reason: "hard_bounce",
          source: "suppression",
          created_at: "2026-01-03T00:00:00Z",
          expires_at: null,
        },
      ],
    };
    const client = createClient(() => Response.json(response));

    const result = await client.audiences.subscribers.get("aud_123", "audmem_1");
    expect(result.mailable).toBe(false);
    expect(result.not_mailable_reasons.map((r) => r.source)).toEqual([
      "newsletter_optout",
      "suppression",
    ]);
  });

  test("addBatch sends POST /audiences/:id/subscribers/batch with results", async () => {
    const client = createClient((input) => {
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/subscribers/batch");
      return Response.json({ results: [{ email_address: "a@shipmail.to", outcome: "created" }] });
    });

    const result = await client.audiences.subscribers.addBatch("aud_123", {
      subscribers: [{ email_address: "a@shipmail.to" }],
    });
    expect(result.results).toHaveLength(1);
  });

  test("addBatch forwards dry_run and returns invalid reasons", async () => {
    const client = createClient(async (input, init) => {
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/subscribers/batch");
      expect(JSON.parse(String(init?.body))).toEqual({
        subscribers: [{ email_address: "alex@gamil.com" }],
        dry_run: true,
      });
      return Response.json({
        dry_run: true,
        results: [
          {
            email_address: "alex@gamil.com",
            outcome: "skipped_invalid",
            reason: "typo",
            suggestion: "alex@gmail.com",
          },
        ],
      });
    });

    const result = await client.audiences.subscribers.addBatch("aud_123", {
      subscribers: [{ email_address: "alex@gamil.com" }],
      dry_run: true,
    });
    expect(result.dry_run).toBe(true);
    const row = result.results[0];
    expect(row?.outcome === "skipped_invalid" ? row.suggestion : null).toBe("alex@gmail.com");
  });

  test("list forwards status and email filters", async () => {
    const response: PaginatedResponse<Subscriber> = {
      data: [mockSubscriber],
      pagination: { next_cursor: null, has_more: false },
    };
    const client = createClient((input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/v1/audiences/aud_123/subscribers");
      expect(url.searchParams.get("status")).toBe("subscribed");
      return Response.json(response);
    });

    await client.audiences.subscribers.list("aud_123", { status: "subscribed" });
  });

  test("getByEmail URL-encodes the email segment", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("GET");
      expect(new URL(String(input)).pathname).toBe(
        "/v1/audiences/aud_123/subscribers/by-email/a%40shipmail.to",
      );
      return Response.json(mockSubscriber);
    });

    const subscriber = await client.audiences.subscribers.getByEmail("aud_123", "a@shipmail.to");
    expect(subscriber.email_address).toBe("a@shipmail.to");
  });

  test("unsubscribe sends POST .../unsubscribe", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe(
        "/v1/audiences/aud_123/subscribers/audmem_1/unsubscribe",
      );
      return Response.json({ ...mockSubscriber, status: "unsubscribed" });
    });

    const subscriber = await client.audiences.subscribers.unsubscribe("aud_123", "audmem_1");
    expect(subscriber.status).toBe("unsubscribed");
  });

  test("unsubscribe sends the scope when given", async () => {
    const client = createClient((_input, init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ scope: "audience" });
      return Response.json({ ...mockSubscriber, status: "unsubscribed" });
    });

    const subscriber = await client.audiences.subscribers.unsubscribe("aud_123", "audmem_1", {
      scope: "audience",
    });
    expect(subscriber.status).toBe("unsubscribed");
  });

  test("resubscribe sends POST .../resubscribe with consent source", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe(
        "/v1/audiences/aud_123/subscribers/audmem_1/resubscribe",
      );
      expect(JSON.parse(String(init?.body))).toEqual({ consent_source: "Signup form" });
      return Response.json({ ...mockSubscriber, status: "subscribed" });
    });

    const subscriber = await client.audiences.subscribers.resubscribe("aud_123", "audmem_1", {
      consent_source: "Signup form",
    });
    expect(subscriber.status).toBe("subscribed");
  });

  test("resendConfirmation sends POST .../resend-confirmation with subscriber ids", async () => {
    const result = {
      object: "confirmation_resend",
      audience_id: "aud_123",
      sent: 1,
      failed: 0,
      skipped: { not_found: 1, not_pending: 0, too_old: 0, resend_limit: 0, recently_sent: 0 },
      remaining: 0,
    };
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe(
        "/v1/audiences/aud_123/subscribers/resend-confirmation",
      );
      expect(JSON.parse(String(init?.body))).toEqual({ subscriber_ids: ["audmem_1", "audmem_2"] });
      return Response.json(result);
    });

    const resend = await client.audiences.subscribers.resendConfirmation("aud_123", {
      subscriber_ids: ["audmem_1", "audmem_2"],
    });
    expect(resend).toEqual(result);
  });

  test("resendConfirmation without params sends an empty body", async () => {
    const client = createClient((_input, init) => {
      expect(JSON.parse(String(init?.body))).toEqual({});
      return Response.json({
        object: "confirmation_resend",
        audience_id: "aud_123",
        sent: 0,
        failed: 0,
        skipped: { not_found: 0, not_pending: 0, too_old: 0, resend_limit: 0, recently_sent: 0 },
        remaining: 0,
      });
    });

    const resend = await client.audiences.subscribers.resendConfirmation("aud_123");
    expect(resend.sent).toBe(0);
  });

  test("remove sends DELETE .../:subscriberId and returns void", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("DELETE");
      expect(new URL(String(input)).pathname).toBe("/v1/audiences/aud_123/subscribers/audmem_1");
      return new Response(null, { status: 204 });
    });

    expect(await client.audiences.subscribers.remove("aud_123", "audmem_1")).toBeUndefined();
  });
});

test("read, replace and publish an audience design and preview it without saving", async () => {
  const draft = newsletterDesignFixture;
  const state = {
    object: "newsletter_design",
    audience_id: "aud_123",
    draft,
    published_version_id: null,
    published: null,
  };
  const requests: { method: string | undefined; path: string; body: string | null }[] = [];
  const client = createClient((url, init) => {
    requests.push({
      method: init?.method,
      path: new URL(String(url)).pathname,
      body: typeof init?.body === "string" ? init.body : null,
    });
    return Response.json(state);
  });
  expect(await client.audiences.getDesign("aud_123")).toEqual(state);
  expect(await client.audiences.updateDesign("aud_123", draft)).toEqual(state);
  expect(await client.audiences.publishDesign("aud_123", draft)).toEqual(state);
  await client.newsletters.preview("nws_123", { design: draft });
  expect(requests).toEqual([
    { method: "GET", path: "/v1/audiences/aud_123/design", body: null },
    { method: "PUT", path: "/v1/audiences/aud_123/design", body: JSON.stringify(draft) },
    {
      method: "POST",
      path: "/v1/audiences/aud_123/design/publish",
      body: JSON.stringify({ expected_draft: draft }),
    },
    {
      method: "POST",
      path: "/v1/newsletters/nws_123/preview",
      body: JSON.stringify({ design: draft }),
    },
  ]);
});

test("website, authors, previews and starting points reach their own paths", async () => {
  const requests: string[] = [];
  const client = createClient((url, init) => {
    const { pathname, search } = new URL(String(url));
    const body = typeof init?.body === "string" ? ` ${init.body}` : "";
    requests.push(`${init?.method} ${pathname}${search}${body}`);
    return init?.method === "DELETE" && pathname.includes("/authors/")
      ? new Response(null, { status: 204 })
      : Response.json({});
  });
  const { audiences, newsletters } = client;
  await audiences.website.get("aud/1");
  await audiences.website.update("aud_1", { title: null, design: { layout: "list" } });
  await audiences.website.preview("aud_1", { changes: { title: "Hi" }, views: ["phone"] });
  await audiences.website.publish("aud_1");
  await audiences.website.unpublish("aud_1");
  await audiences.website.setDomain("aud_1", { hostname: "news.example.com" });
  await audiences.website.checkDomain("aud_1");
  await audiences.website.removeDomain("aud_1");
  await audiences.authors.list("aud_1");
  await audiences.authors.create("aud_1", { name: "Ana" });
  await audiences.authors.update("aud_1", "nwsaut_1", { show_on_web: false });
  await audiences.authors.delete("aud_1", "nwsaut_1");
  await audiences.previewDesign("aud_1", { layout: "bold", views: ["dark"] });
  await newsletters.previewImages("nws_1", { views: ["desktop"] });
  await newsletters.listStartingPoints({ kind: "layouts", id: "digest" });
  expect(requests).toEqual([
    "GET /v1/audiences/aud%2F1/website",
    'PATCH /v1/audiences/aud_1/website {"title":null,"design":{"layout":"list"}}',
    'POST /v1/audiences/aud_1/website/preview {"changes":{"title":"Hi"},"views":["phone"]}',
    "POST /v1/audiences/aud_1/website/publish",
    "POST /v1/audiences/aud_1/website/unpublish",
    'PUT /v1/audiences/aud_1/website/domain {"hostname":"news.example.com"}',
    "POST /v1/audiences/aud_1/website/domain/check",
    "DELETE /v1/audiences/aud_1/website/domain",
    "GET /v1/audiences/aud_1/authors",
    'POST /v1/audiences/aud_1/authors {"name":"Ana"}',
    'PATCH /v1/audiences/aud_1/authors/nwsaut_1 {"show_on_web":false}',
    "DELETE /v1/audiences/aud_1/authors/nwsaut_1",
    'POST /v1/audiences/aud_1/design/preview {"layout":"bold","views":["dark"]}',
    'POST /v1/newsletters/nws_1/preview/images {"views":["desktop"]}',
    "GET /v1/newsletters/starting-points?kind=layouts&id=digest",
  ]);
});
