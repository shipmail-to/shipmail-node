import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, spyOn, test } from "bun:test";

import designFixture from "./__fixtures__/newsletter-design.json";
import { isMainModule, runCli } from "./cli.js";
import { VERSION } from "./version.js";

type CapturedRequest = {
  readonly url: URL;
  readonly init: RequestInit | undefined;
};

function createOutput() {
  let text = "";
  return {
    out: {
      write(chunk: string) {
        text += chunk;
      },
    },
    text: () => text,
  };
}

function jsonResponse(value: unknown, init?: ResponseInit): Response {
  return Response.json(value, init);
}

function stubFetch(
  handler: (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return handler as typeof fetch;
}

function headersFrom(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

async function readJsonBody(init: RequestInit | undefined): Promise<unknown> {
  if (typeof init?.body !== "string") {
    throw new Error("expected JSON string request body");
  }
  return JSON.parse(init.body);
}

describe("shipmail CLI", () => {
  const opaqueCalendarEventId = "evt:opaque.123";

  test("updates booking settings with explicit false and multiple embed sites", async () => {
    const stdout = createOutput();
    const code = await runCli(
      [
        "booking-settings",
        "update",
        "--corners",
        "soft",
        "--show-badge",
        "false",
        "--embed-site",
        "example.com",
        "--embed-site",
        "partner.example",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          expect(new URL(String(input)).pathname).toBe("/api/v1/booking-settings");
          expect(init?.method).toBe("PATCH");
          expect(await readJsonBody(init)).toEqual({
            corners: "soft",
            show_badge: false,
            embed_allowed_sites: ["example.com", "partner.example"],
          });
          return jsonResponse({ entitled: true });
        }),
      },
    );
    expect(code).toBe(0);
    expect(stdout.text()).toContain('"entitled": true');
  });

  test("assigns a conversation with thread-attention --assign-to", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch((input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "inbox_thread_attention", assigned_member_id: null });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(["inbox", "thread-attention", "mbx_123", "thr_123", "--assign-to", "mem_123"], {
        env,
        fetch,
        stdout: createOutput().out,
      }),
    ).toBe(0);
    expect(
      await runCli(["inbox", "thread-attention", "mbx_123", "thr_123", "--assign-to", "null"], {
        env,
        fetch,
        stdout: createOutput().out,
      }),
    ).toBe(0);
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/v1/mailboxes/mbx_123/inbox/threads/thr_123",
      "/v1/mailboxes/mbx_123/inbox/threads/thr_123",
    ]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({ assigned_member_id: "mem_123" });
    expect(await readJsonBody(requests[1]?.init)).toEqual({ assigned_member_id: null });
  });

  test("tracks a reply with thread-attention --track-reply", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch((input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({
        object: "inbox_thread_attention",
        attention_state: "waiting_on_them",
        version: 4,
      });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(
        [
          "inbox",
          "thread-attention",
          "mbx_123",
          "thr_123",
          "--track-reply",
          "true",
          "--follow-up-at",
          "2027-01-15T09:00:00Z",
          "--expected-version",
          "3",
        ],
        { env, fetch, stdout: createOutput().out },
      ),
    ).toBe(0);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      track_reply: true,
      follow_up_at: "2027-01-15T09:00:00Z",
      expected_version: 3,
    });
  });

  test("prints help without requiring an API key", async () => {
    const stdout = createOutput();
    const stderr = createOutput();

    const code = await runCli(["--help"], { stdout: stdout.out, stderr: stderr.out, env: {} });

    expect(code).toBe(0);
    expect(stderr.text()).toBe("");
    expect(stdout.text()).toContain("shipmail status");
    expect(stdout.text()).toContain("shipmail docs search");
    expect(stdout.text()).toContain("shipmail capabilities");
    expect(stdout.text()).toContain("shipmail api <METHOD> <PATH>");
    expect(stdout.text()).toContain("shipmail automations create");
    expect(stdout.text()).toContain("shipmail calendar events list");
    expect(stdout.text()).toContain("shipmail calendar calendars list");
    expect(stdout.text()).toContain("shipmail booking-pages create");
    expect(stdout.text()).toContain("shipmail booking-links create");
    expect(stdout.text()).toContain("shipmail members list");
    expect(stdout.text()).toContain("shipmail members invite <email> --role admin|member");
    expect(stdout.text()).toContain("shipmail members mailboxes grant <member-id> <mailbox-id>");
    expect(stdout.text()).toContain("shipmail members manage-only <member-id> on|off");
    expect(stdout.text()).toContain("role is owner, admin, or member");
    expect(stdout.text()).toContain("selected IDs may be limited");
    expect(stdout.text()).toContain("shipmail inbox list <mailbox-id>");
    expect(stdout.text()).toContain("shipmail mailboxes import-resume <id> <import-id>");
    expect(stdout.text()).toContain(
      "shipmail mailboxes import-restore <id> <import-id> --file-id impf_...",
    );
    expect(stdout.text()).toContain("shipmail mailboxes import-stop-sync <id> <import-id>");
    expect(stdout.text()).toContain("[--search text]");
    expect(stdout.text()).toContain("--conferencing-provider zoom|google_meet|none");
    expect(stdout.text()).toContain("--styling-mode <styled|plain>");
    expect(stdout.text()).toContain("--track-engagement <true|false>");
    expect(stdout.text()).toContain("--publish-target <email_and_website|email|website>");
    expect(stdout.text()).toContain("--add-utm-tags <true|false>");
    expect(stdout.text()).toContain("--view-in-browser <true|false>");
    expect(stdout.text()).toContain("--view-in-browser-default <true|false>");
    expect(stdout.text()).toContain("--publish-target-default <email_and_website|email|website>");
    expect(stdout.text()).toContain("--add-utm-tags-default <true|false>");
    expect(stdout.text()).toContain("--feed-entry-url-default <url|null>");
    expect(stdout.text()).toContain("--track-engagement-default <true|false>");
    expect(stdout.text()).toContain("--cleanup-send-last-chance <true|false>");
    expect(stdout.text()).toContain("accept bare text or sanitized inline HTML");
  });

  test("resumes an uploaded mailbox import", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["mailboxes", "import-resume", "mbx_1", "imp_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "mailbox_import", id: "imp_1", status: "queued" });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/mailboxes/mbx_1/imports/imp_1/resume");
    expect(captured?.init?.method).toBe("POST");
    expect(JSON.parse(stdout.text())).toMatchObject({ id: "imp_1", status: "queued" });
  });

  test("stops fetching new mail for a mailbox import", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["mailboxes", "import-stop-sync", "mbx_1", "imp_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "import", id: "imp_1", status: "completed" });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/mailboxes/mbx_1/imports/imp_1/stop");
    expect(captured?.init?.method).toBe("POST");
    expect(JSON.parse(stdout.text())).toMatchObject({ id: "imp_1", status: "completed" });
  });

  test("restores a missing uploaded mailbox import source", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["mailboxes", "import-restore", "mbx_1", "imp_1", "--file-id", "impf_1"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "mailbox_import", id: "imp_1", status: "queued" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/mailboxes/mbx_1/imports/imp_1/restore");
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.init?.body).toBe(JSON.stringify({ file_ids: ["impf_1"] }));
    expect(JSON.parse(stdout.text())).toMatchObject({ id: "imp_1", status: "queued" });
  });

  test("prints version from global flag", async () => {
    const stdout = createOutput();

    const code = await runCli(["--version"], { stdout: stdout.out, env: {} });

    expect(code).toBe(0);
    expect(stdout.text()).toBe(`${VERSION}\n`);
  });

  test("detects npm bin symlinks as the main module", () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-cli-"));
    try {
      const target = join(dir, "cli.js");
      const link = join(dir, "shipmail");
      writeFileSync(target, "");
      symlinkSync(target, link);

      expect(isMainModule(pathToFileURL(target).href, link)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test.each([false, true])("searches docs with the API key (JSON: %s)", async (json) => {
    const stdout = createOutput();
    const result = {
      object: "list",
      data: [
        {
          object: "docs_result",
          title: "Domains",
          heading: "Verify a domain",
          text: "Run a DNS verification check.",
          url: "https://shipmail.to/docs/api/domains#verify-a-domain",
        },
      ],
    };
    const code = await runCli(
      ["docs", "search", "verify a domain", "--limit", "3", ...(json ? ["--json"] : [])],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch((input, init) => {
          const url = new URL(String(input));
          expect(url.pathname).toBe("/api/v1/docs/search");
          expect(url.searchParams.get("q")).toBe("verify a domain");
          expect(url.searchParams.get("limit")).toBe("3");
          expect(init?.method).toBe("GET");
          expect(headersFrom(init).get("Authorization")).toBe("Bearer sm_live_test");
          return jsonResponse(result);
        }),
      },
    );
    expect(code).toBe(0);
    if (json) {
      expect(JSON.parse(stdout.text())).toEqual(result);
    } else {
      expect(stdout.text()).toBe(
        "Domains · Verify a domain\nhttps://shipmail.to/docs/api/domains#verify-a-domain\n",
      );
    }
  });

  test("checks status without authentication", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["status"], {
      stdout: stdout.out,
      env: {},
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          status: "ok",
          version: "1.0.0",
          time: "2026-05-14T00:00:00Z",
          request_id: "req_123",
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/status");
    expect(captured?.init?.method).toBe("GET");
    expect(headersFrom(captured?.init).has("authorization")).toBe(false);
    expect(JSON.parse(stdout.text())).toEqual({
      status: "ok",
      version: "1.0.0",
      time: "2026-05-14T00:00:00Z",
      request_id: "req_123",
    });
  });

  test("prints authenticated capability discovery", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["capabilities"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          capability_version: "1.0.0",
          scopes: ["messages:send"],
          constraints: {},
          allowed_mcp_tools: ["shipmail_send_message"],
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/capabilities");
    expect(headersFrom(captured?.init).get("authorization")).toBe("Bearer sm_live_test");
    expect(stdout.text()).toContain("shipmail_send_message");
  });

  test("lists the organizations the credential reaches", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["organization", "list"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          object: "list",
          data: [{ id: "org_1", name: "Acme", role: "owner" }],
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/organizations");
    expect(stdout.text()).toContain('"role": "owner"');
  });

  test("prints organization access", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["organization", "access"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          object: "organization_access",
          organization: { id: "org_1", name: "Acme", default_timezone: null },
          plan: "free",
          has_access: false,
          trial: { active: false, ends_at: null, eligible: true },
          mailboxes: { limit: 0, used: 0 },
          newsletters_allowed: false,
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/organization/access");
    expect(stdout.text()).toContain('"has_access": false');
  });

  test("clears the organization's default time zone with none", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["organization", "update", "--default-timezone", "none"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          object: "organization",
          id: "org_1",
          name: "Acme",
          default_timezone: null,
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PATCH");
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/organization");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({ default_timezone: null });
  });

  test("updates the models switch", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      ["organization", "ai-settings", "update", "--models-enabled", "false"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "organization_ai_settings",
            models_enabled: false,
            automatic_send_enabled: false,
            effective: { models_enabled: false, automatic_send_enabled: false },
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PATCH");
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/organization/ai-settings");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({ models_enabled: false });
  });

  test("refuses an AI settings update without a switch", async () => {
    const stderr = createOutput();
    const code = await runCli(["organization", "ai-settings", "update"], {
      stdout: createOutput().out,
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Pass --models-enabled true|false");
  });

  test("prints the owner's link on a refusal the owner can lift", async () => {
    const stderr = createOutput();
    const code = await runCli(
      ["mailboxes", "create", "--domain-id", "dom_1", "--address", "hi", "--generate-password"],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () =>
          jsonResponse(
            {
              error: {
                type: "quota_exceeded",
                message: "Mailbox limit reached (3/3).",
                request_id: "req_q",
                reason: "trial_capacity",
                action_url: "https://shipmail.to/billing?org=org_1",
                limit: { resource: "mailboxes", used: 3, limit: 3, scope: "trial" },
              },
            },
            { status: 403 },
          ),
        ),
      },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Mailbox limit reached (3/3). (HTTP 403)");
    expect(stderr.text()).toContain(
      "Ask the organization owner to open (trial_capacity): https://shipmail.to/billing?org=org_1",
    );
    expect(stderr.text()).toContain("Limit: mailboxes 3 of 3 (trial)");
  });

  test("prints no owner line for an older server's error", async () => {
    const stderr = createOutput();
    await runCli(
      ["mailboxes", "create", "--domain-id", "dom_1", "--address", "hi", "--generate-password"],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () =>
          jsonResponse(
            { error: { type: "quota_exceeded", message: "Mailbox limit reached." } },
            { status: 403 },
          ),
        ),
      },
    );
    expect(stderr.text()).not.toContain("organization owner");
  });

  test("lists public member roles with selected mailbox access", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      data: [
        {
          object: "member",
          id: "mem_admin",
          email: "admin@example.com",
          name: "Admin",
          role: "admin",
          mailbox_access: { scope: "selected", mailbox_ids: ["mbx_support"] },
          created_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      pagination: { next_cursor: null, has_more: false },
    };

    const code = await runCli(["members", "list", "--limit", "25", "--cursor", "cur_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse(response);
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/members");
    expect(captured?.url.searchParams.get("limit")).toBe("25");
    expect(captured?.url.searchParams.get("cursor")).toBe("cur_1");
    expect(stdout.text()).toBe(`${JSON.stringify(response, null, 2)}\n`);
  });

  test("adds a suppression with a scope", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      object: "suppression",
      email_address: "reader@example.com",
      reason: "manual",
      scope: "marketing",
      expires_at: null,
      created_at: "2026-10-14T00:00:00.000Z",
    };

    const code = await runCli(
      ["suppressions", "add", "reader@example.com", "--scope", "marketing"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(response, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/suppressions");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      email: "reader@example.com",
      scope: "marketing",
    });
    expect(stdout.text()).toBe(`${JSON.stringify(response, null, 2)}\n`);
  });

  test("adds a suppression without a scope, leaving the default to the API", async () => {
    let body: unknown;
    const code = await runCli(["suppressions", "add", "reader@example.com"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (_input, init) => {
        body = JSON.parse(String(init?.body));
        return jsonResponse({}, { status: 201 });
      }),
    });

    expect(code).toBe(0);
    expect(body).toEqual({ email: "reader@example.com" });
  });

  test("lists suppressions filtered by scope", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      data: [
        {
          object: "suppression",
          email_address: "reader@example.com",
          reason: "complaint",
          scope: "marketing",
          expires_at: null,
          created_at: "2026-10-01T00:00:00.000Z",
        },
      ],
      pagination: { next_cursor: null, has_more: false },
    };

    const code = await runCli(["suppressions", "list", "--scope", "marketing"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse(response);
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/suppressions");
    expect(captured?.url.searchParams.get("scope")).toBe("marketing");
    expect(stdout.text()).toBe(`${JSON.stringify(response, null, 2)}\n`);
  });

  test("lists newsletter opt-outs filtered by reason", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["suppressions", "list", "--reason", "unsubscribe"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
      }),
    });
    expect(code).toBe(0);
    expect(captured?.url.searchParams.get("reason")).toBe("unsubscribe");

    const stderr = createOutput();
    const invalid = await runCli(["suppressions", "list", "--reason", "bounced"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });
    expect(invalid).not.toBe(0);
    expect(stderr.text()).toContain(
      "--reason must be one of: hard_bounce, complaint, manual, soft_bounce, unsubscribe.",
    );
  });

  test("checks one exact address", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["suppressions", "list", "--email", "reader@example.com"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
      }),
    });
    expect(code).toBe(0);
    expect(captured?.url.searchParams.get("email")).toBe("reader@example.com");
  });

  test("lifts a newsletter opt-out with fresh consent", async () => {
    let captured: CapturedRequest | undefined;
    const stdout = createOutput();
    const lift = {
      object: "newsletter_opt_out_lift",
      email_address: "reader@example.com",
      consent_source: "Asked to rejoin by email",
      consent_attested_at: "2026-11-09T10:00:00.000Z",
      opted_out_at: "2026-10-01T08:00:00.000Z",
      newsletter_id: null,
    };
    const code = await runCli(
      [
        "suppressions",
        "resubscribe",
        "reader@example.com",
        "--consent-source",
        "Asked to rejoin by email",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(lift);
        }),
      },
    );
    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe(
      "/api/v1/newsletter-opt-outs/reader%40example.com/resubscribe",
    );
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      consent_source: "Asked to rejoin by email",
    });
    expect(JSON.parse(stdout.text())).toEqual(lift);

    const stderr = createOutput();
    const missing = await runCli(["suppressions", "resubscribe", "reader@example.com"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });
    expect(missing).not.toBe(0);
    expect(stderr.text()).toContain("--consent-source");
  });

  test("prints the removal when a newsletter opt-out remains", async () => {
    const stdout = createOutput();
    const removal = {
      object: "suppression_removal",
      email_address: "reader@example.com",
      removed: true,
      newsletter_optout_remains: true,
      message: "The suppression was removed. The newsletter opt-out remains.",
    };
    const code = await runCli(["suppressions", "remove", "reader@example.com"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse(removal)),
    });
    expect(code).toBe(0);
    expect(JSON.parse(stdout.text())).toEqual(removal);
  });

  test("prints the consent_opt_out detail when only an opt-out exists", async () => {
    const stderr = createOutput();
    const code = await runCli(["suppressions", "remove", "reader@example.com"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () =>
        jsonResponse(
          {
            error: {
              type: "conflict",
              message: "This address unsubscribed from your newsletters.",
              details: [
                {
                  field: "email",
                  code: "consent_opt_out",
                  message: "Resubscribe the subscriber instead.",
                },
              ],
            },
          },
          { status: 409 },
        ),
      ),
    });
    expect(code).not.toBe(0);
    expect(stderr.text()).toContain("email: Resubscribe the subscriber instead. (consent_opt_out)");
  });

  test("removes several suppressions at once and prints each result", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      results: [
        {
          email_address: "bounced@example.com",
          outcome: "removed",
          newsletter_optout_remains: false,
        },
        {
          email_address: "reader@example.com",
          outcome: "skipped_consent_opt_out",
          newsletter_optout_remains: true,
        },
      ],
    };
    const code = await runCli(
      ["suppressions", "remove-batch", "bounced@example.com", "reader@example.com"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(response);
        }),
      },
    );
    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/suppressions/batch-remove");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      emails: ["bounced@example.com", "reader@example.com"],
    });
    expect(JSON.parse(stdout.text())).toEqual(response);
  });

  test("refuses remove-batch without an address", async () => {
    const stderr = createOutput();
    const code = await runCli(["suppressions", "remove-batch"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });
    expect(code).not.toBe(0);
    expect(stderr.text()).toContain("Missing email.");
  });

  test("lists suppressions of a stream scope but adds only all or marketing", async () => {
    let captured: CapturedRequest | undefined;
    const listed = await runCli(["suppressions", "list", "--scope", "transactional"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
      }),
    });
    expect(listed).toBe(0);
    expect(captured?.url.searchParams.get("scope")).toBe("transactional");

    const stderr = createOutput();
    const added = await runCli(
      ["suppressions", "add", "reader@example.com", "--scope", "mailbox"],
      {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => jsonResponse({})),
      },
    );
    expect(added).not.toBe(0);
    expect(stderr.text()).toContain("--scope must be one of: all, marketing.");
  });

  test("upserts a customer by external id with identifiers and fields", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "customers",
        "upsert",
        "hubspot",
        "contact/42",
        "--name",
        "Jane Doe",
        "--email",
        "jane@acme.com",
        "--domain",
        "acme.com",
        "--fields",
        '{"plan":"enterprise","seats":12}',
        "--clear-service-level",
        "--tag",
        "VIP",
        "--tag",
        "beta",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({}, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PUT");
    expect(captured?.url.pathname).toBe("/api/v1/customers/external/hubspot/contact%2F42");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      name: "Jane Doe",
      service_level_id: null,
      fields: { plan: "enterprise", seats: 12 },
      tags: ["VIP", "beta"],
      identifiers: [
        { kind: "email", value: "jane@acme.com" },
        { kind: "domain", value: "acme.com" },
      ],
    });
  });

  test("clears a customer's tags, and refuses --tag with --clear-tags", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["customers", "update", "cust_1", "--clear-tags"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({});
      }),
    });
    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PATCH");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({ tags: [] });

    const stderr = createOutput();
    const refused = await runCli(
      ["customers", "update", "cust_1", "--tag", "vip", "--clear-tags"],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => jsonResponse({})),
      },
    );
    expect(refused).not.toBe(0);
    expect(stderr.text()).toContain("Use --tag or --clear-tags, not both.");
  });

  test("lists customers by domain and refuses fields that are not an object", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["customers", "list", "--domain", "acme.com", "--tag", "vip"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
      }),
    });
    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/customers");
    expect(captured?.url.searchParams.get("domain")).toBe("acme.com");
    expect(captured?.url.searchParams.get("tag")).toBe("vip");

    const stderr = createOutput();
    const refused = await runCli(["customers", "create", "--fields", "[1]"], {
      stdout: createOutput().out,
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });
    expect(refused).not.toBe(0);
    expect(stderr.text()).toContain("--fields must be a JSON object");
  });

  test("creates a template with fallbacks, a body from a file, and publish", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-template-"));
    const htmlPath = join(dir, "welcome.html");
    writeFileSync(htmlPath, "<p>Hi {{name}}, plan {{plan}}</p>");
    let captured: CapturedRequest | undefined;
    try {
      const code = await runCli(
        [
          "templates",
          "create",
          "--name",
          "Welcome",
          "--subject",
          "Welcome, {{name}}",
          "--html",
          `@${htmlPath}`,
          "--fallback",
          "plan=Free, for now",
          "--fallback",
          "name=there",
          "--publish",
        ],
        {
          stdout: createOutput().out,
          env: { SHIPMAIL_API_KEY: "sm_live_test" },
          fetch: stubFetch(async (input, init) => {
            captured = { url: new URL(String(input)), init };
            return jsonResponse({ object: "template", id: "tpl_123" }, { status: 201 });
          }),
        },
      );

      expect(code).toBe(0);
      expect(captured?.init?.method).toBe("POST");
      expect(captured?.url.pathname).toBe("/api/v1/templates");
      expect(await readJsonBody(captured?.init)).toEqual({
        name: "Welcome",
        subject: "Welcome, {{name}}",
        html: "<p>Hi {{name}}, plan {{plan}}</p>",
        fallbacks: { plan: "Free, for now", name: "there" },
        publish: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("updates a template draft, clearing html and fallbacks", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "templates",
        "update",
        "tpl_123",
        "--subject",
        "Hello",
        "--text",
        "Hi",
        "--clear-html",
        "--clear-fallbacks",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "template", id: "tpl_123" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PATCH");
    expect(captured?.url.pathname).toBe("/api/v1/templates/tpl_123");
    expect(await readJsonBody(captured?.init)).toEqual({
      subject: "Hello",
      html: null,
      text: "Hi",
      fallbacks: {},
    });
  });

  test("routes the other template commands to their endpoints", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse({ object: "template", id: "tpl_123" });
    });
    const commands: readonly (readonly string[])[] = [
      ["templates", "list", "--limit", "10"],
      ["templates", "get", "tpl_123"],
      ["templates", "publish", "tpl_123"],
      ["templates", "render", "tpl_123", "--var", "name=Ada", "--template-version", "2"],
      ["templates", "versions", "tpl_123", "--cursor", "cur_1"],
      ["templates", "version", "tpl_123", "2"],
      ["templates", "restore", "tpl_123", "1"],
      ["templates", "delete", "tpl_123"],
    ];

    for (const args of commands) {
      const code = await runCli(args, {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      });
      expect(code).toBe(0);
    }

    expect(
      requests.map(({ url, init }) => `${init?.method ?? "GET"} ${url.pathname}${url.search}`),
    ).toEqual([
      "GET /api/v1/templates?limit=10",
      "GET /api/v1/templates/tpl_123",
      "POST /api/v1/templates/tpl_123/publish",
      "POST /api/v1/templates/tpl_123/render",
      "GET /api/v1/templates/tpl_123/versions?cursor=cur_1",
      "GET /api/v1/templates/tpl_123/versions/2",
      "POST /api/v1/templates/tpl_123/versions/1/restore",
      "DELETE /api/v1/templates/tpl_123",
    ]);
    expect(await readJsonBody(requests[3]?.init)).toEqual({
      variables: { name: "Ada" },
      version: 2,
    });
  });

  test("sends a message by template with string variables", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "messages",
        "send",
        "--from",
        "hello@example.com",
        "--to",
        "ada@example.com",
        "--template",
        "tpl_123",
        "--template-version",
        "3",
        "--var",
        "name=Ada",
        "--var",
        "count=3",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "message", id: "msg_123" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/messages");
    expect(await readJsonBody(captured?.init)).toEqual({
      from: "hello@example.com",
      to: ["ada@example.com"],
      template: { id: "tpl_123", version: 3, variables: { name: "Ada", count: "3" } },
    });
  });

  test("prints validation detail codes from a refused template send", async () => {
    const stderr = createOutput();
    const code = await runCli(
      [
        "messages",
        "send",
        "--from",
        "a@example.com",
        "--to",
        "b@example.com",
        "--template",
        "tpl_1",
      ],
      {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () =>
          jsonResponse(
            {
              error: {
                type: "validation_error",
                message: "Template variables are invalid.",
                details: [
                  {
                    field: "template.variables.name",
                    message: "Missing variable name.",
                    code: "missing_variable",
                  },
                ],
              },
            },
            { status: 422 },
          ),
        ),
      },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain(
      "template.variables.name: Missing variable name. (missing_variable)",
    );
  });

  test("refuses invalid template flag combinations before any request", async () => {
    const send = ["messages", "send", "--from", "a@example.com", "--to", "b@example.com"];
    const cases: readonly { readonly args: readonly string[]; readonly message: string }[] = [
      {
        args: [...send, "--template", "tpl_1", "--subject", "Hi"],
        message: "--subject cannot be used with --template",
      },
      {
        args: [...send, "--template", "tpl_1", "--html", "<p>Hi</p>"],
        message: "--html cannot be used with --template",
      },
      {
        args: [...send, "--subject", "Hi", "--text", "Hi", "--var", "name=Ada"],
        message: "--template-version and --var need --template.",
      },
      {
        args: [...send, "--template", "tpl_1", "--var", "name"],
        message: "--var must use key=value format.",
      },
      {
        args: ["templates", "create", "--name", "Welcome", "--subject", "Hi"],
        message: "Provide --html or --text.",
      },
      {
        args: ["templates", "update", "tpl_1", "--html", "<p>Hi</p>", "--clear-html"],
        message: "Use either --html or --clear-html, not both.",
      },
      {
        args: ["templates", "update", "tpl_1"],
        message: "Provide at least one field to change.",
      },
      {
        args: ["templates", "version", "tpl_1", "latest"],
        message: "Version must be a positive integer.",
      },
    ];

    for (const { args, message } of cases) {
      const stderr = createOutput();
      let called = false;
      const code = await runCli(args, {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({});
        }),
      });

      expect(called).toBe(false);
      expect(code).toBe(1);
      expect(stderr.text()).toContain(message);
    }
  });

  test("gets an owner with implicit all-mailbox access", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      object: "member",
      id: "mem_owner",
      email: "owner@example.com",
      name: "Owner",
      role: "owner",
      mailbox_access: { scope: "all", mailbox_ids: [] },
      created_at: "2026-10-01T00:00:00.000Z",
    };

    const code = await runCli(["members", "get", "mem_owner"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse(response);
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/members/mem_owner");
    expect(stdout.text()).toBe(`${JSON.stringify(response, null, 2)}\n`);
  });

  test("invites a member with selected mailboxes and an idempotency key", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const response = {
      object: "invitation",
      id: "inv_sam",
      email: "sam@example.com",
      role: "member",
      mailbox_access: { scope: "selected", mailbox_ids: ["mbx_support", "mbx_sales"] },
      newsletter_role: "editor",
      created_at: "2026-10-27T00:00:00.000Z",
      expires_at: "2026-11-03T00:00:00.000Z",
    };

    const code = await runCli(
      [
        "members",
        "invite",
        "sam@example.com",
        "--role",
        "member",
        "--mailbox",
        "mbx_support",
        "--mailbox",
        "mbx_sales",
        "--newsletter-editor",
        "--idempotency-key",
        "invite-sam",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(response, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/members/invitations");
    expect(headersFrom(captured?.init).get("idempotency-key")).toBe("invite-sam");
    expect(await readJsonBody(captured?.init)).toEqual({
      email: "sam@example.com",
      role: "member",
      mailbox_ids: ["mbx_support", "mbx_sales"],
      newsletter_role: "editor",
    });
    expect(stdout.text()).toBe(`${JSON.stringify(response, null, 2)}\n`);
  });

  test.each(["invite_no_mailbox"])("prints the %s refusal code", async (refusal) => {
    const stderr = createOutput();
    const code = await runCli(["members", "invite", "sam@acme.com", "--role", "member"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () =>
        jsonResponse(
          {
            error: { type: "validation_error", code: refusal, message: "Invitation refused." },
          },
          { status: 422 },
        ),
      ),
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain(`Invitation refused. (HTTP 422) code=${refusal}`);
  });

  test.each([
    [429, "rate_limit_error", "sending_throttled"],
    [403, "quota_exceeded", undefined],
  ] as const)("prints the detail codes of a %i %s", async (status, type, topCode) => {
    const stderr = createOutput();
    const code = await runCli(["members", "invite", "sam@acme.com", "--role", "member"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () =>
        jsonResponse(
          {
            error: {
              type,
              ...(topCode ? { code: topCode } : {}),
              message: "Send refused.",
              details: [
                { field: "to", code: "daily_limit", message: "The daily send limit is reached." },
              ],
            },
          },
          { status },
        ),
      ),
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("  to: The daily send limit is reached. (daily_limit)");
    if (topCode) expect(stderr.text()).toContain(`code=${topCode}`);
  });

  test.each(["approve", "reject"])("can %s an invitation claim", async (decision) => {
    const stdout = createOutput();
    const exitCode = await runCli(["members", "invitations", decision, "inv_sam"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        expect(init?.method).toBe("POST");
        expect(new URL(String(input)).pathname).toBe(
          `/api/v1/members/invitations/inv_sam/${decision}`,
        );
        return new Response(null, { status: 204 });
      }),
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.text())).toEqual({ ok: true, id: "inv_sam" });
  });

  test("invites an admin with every mailbox", async () => {
    let body: unknown;
    const code = await runCli(
      ["members", "invite", "ops@example.com", "--role", "admin", "--all-mailboxes"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (_input, init) => {
          body = await readJsonBody(init);
          return jsonResponse({}, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(body).toEqual({ email: "ops@example.com", role: "admin", mailbox_access: "all" });
  });

  test("rejects an invitation that mixes every mailbox with selected ones", async () => {
    const stderr = createOutput();
    const code = await runCli(
      [
        "members",
        "invite",
        "ops@example.com",
        "--role",
        "admin",
        "--all-mailboxes",
        "--mailbox",
        "mbx_support",
      ],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Use either --all-mailboxes or --mailbox, not both.");
  });

  test("invites an admin as Manage only and refuses mailboxes with it", async () => {
    let body: unknown;
    const code = await runCli(
      ["members", "invite", "setup@agency.test", "--role", "admin", "--manage-only"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (_input, init) => {
          body = await readJsonBody(init);
          return jsonResponse({}, { status: 201 });
        }),
      },
    );
    expect(code).toBe(0);
    expect(body).toEqual({ email: "setup@agency.test", role: "admin", manage_only: true });

    const stderr = createOutput();
    const refused = await runCli(
      [
        "members",
        "invite",
        "setup@agency.test",
        "--role",
        "admin",
        "--manage-only",
        "--all-mailboxes",
      ],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );
    expect(refused).toBe(1);
    expect(stderr.text()).toContain("--manage-only applies to the admin role only");
  });

  test("switches a member to Manage only and back", async () => {
    const requests: { readonly path: string; readonly body: unknown }[] = [];
    const fetch = stubFetch(async (input, init) => {
      expect(init?.method).toBe("PUT");
      requests.push({ path: new URL(String(input)).pathname, body: await readJsonBody(init) });
      return jsonResponse({});
    });
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch,
    };

    expect(await runCli(["members", "manage-only", "mem_sam", "on"], options)).toBe(0);
    expect(await runCli(["members", "manage-only", "mem_sam", "off"], options)).toBe(0);
    expect(requests).toEqual([
      { path: "/api/v1/members/mem_sam/manage-only", body: { manage_only: true } },
      { path: "/api/v1/members/mem_sam/manage-only", body: { manage_only: false } },
    ]);

    const stderr = createOutput();
    expect(
      await runCli(["members", "manage-only", "mem_sam", "maybe"], {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
      }),
    ).toBe(1);
    expect(stderr.text()).toContain("Use on or off.");
  });

  test("rejects an unknown invitation role", async () => {
    const stderr = createOutput();
    const code = await runCli(["members", "invite", "ops@example.com", "--role", "owner"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--role must be admin or member.");
  });

  test("lists and cancels member invitations", async () => {
    const stdout = createOutput();
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : jsonResponse({ data: [] });
    });
    const options = { stdout: stdout.out, env: { SHIPMAIL_API_KEY: "sm_live_test" }, fetch };

    expect(await runCli(["members", "invitations", "list"], options)).toBe(0);
    expect(await runCli(["members", "invitations", "cancel", "inv_sam"], options)).toBe(0);

    expect(requests.map((request) => [request.init?.method, request.url.pathname])).toEqual([
      ["GET", "/api/v1/members/invitations"],
      ["DELETE", "/api/v1/members/invitations/inv_sam"],
    ]);
    expect(stdout.text()).toContain(JSON.stringify({ ok: true, id: "inv_sam" }, null, 2));
  });

  test("shares and unshares a mailbox with a member", async () => {
    const requests: CapturedRequest[] = [];
    const member = {
      object: "member",
      id: "mem_sam",
      email: "sam@example.com",
      name: "Sam",
      role: "member",
      mailbox_access: { scope: "selected", mailbox_ids: ["mbx_sales"] },
      created_at: "2026-10-01T00:00:00.000Z",
    };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse(member);
    });
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch,
    };

    expect(await runCli(["members", "mailboxes", "grant", "mem_sam", "mbx_sales"], options)).toBe(
      0,
    );
    expect(await runCli(["members", "mailboxes", "revoke", "mem_sam", "mbx_sales"], options)).toBe(
      0,
    );

    expect(requests.map((request) => [request.init?.method, request.url.pathname])).toEqual([
      ["PUT", "/api/v1/members/mem_sam/mailboxes/mbx_sales"],
      ["DELETE", "/api/v1/members/mem_sam/mailboxes/mbx_sales"],
    ]);
  });

  test("creates and manually runs an automation", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse(
        new URL(String(input)).pathname.endsWith("/run")
          ? { object: "automation_run", id: "aar_1", status: "queued" }
          : { object: "automation", id: "aaut_1", status: "active" },
      );
    });
    const env = { SHIPMAIL_API_KEY: "sm_live_test" };
    const definition = {
      trigger: { type: "manual", mailbox_ids: ["mbx_1"] },
      conditions: [],
      actions: [{ type: "generate_mail_report", metric: "received", lookback_minutes: 1_440 }],
      mode: "draft",
      scope: { mailbox_ids: ["mbx_1"], calendar_addresses: [] },
    };

    expect(
      await runCli(
        [
          "automations",
          "create",
          "--name",
          "Daily brief",
          "--definition",
          JSON.stringify(definition),
        ],
        { stdout: createOutput().out, env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(["automations", "run", "aaut_1"], {
        stdout: createOutput().out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(requests.map(({ url, init }) => `${init?.method} ${url.pathname}`)).toEqual([
      "POST /api/v1/automations",
      "POST /api/v1/automations/aaut_1/run",
    ]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      name: "Daily brief",
      definition,
    });
  });

  test("tests an automation on one message", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      ["automations", "test", "aaut_1", "--mailbox-id", "mbx_1", "--message-id", "eml_1"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "automation_test", would_run: true });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/automations/aaut_1/test");
    expect(await readJsonBody(captured?.init)).toEqual({
      mailbox_id: "mbx_1",
      message_id: "eml_1",
    });
  });

  test("creates an audience with consent_source", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["audiences", "create", "Newsletter", "--consent-source", "Signup form"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(
            { object: "audience", id: "aud_1", name: "Newsletter" },
            { status: 201 },
          );
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/audiences");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      name: "Newsletter",
      consent_source: "Signup form",
    });
    expect(JSON.parse(stdout.text()).id).toBe("aud_1");
  });

  test("updates audience feed settings", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "audiences",
        "feed",
        "update",
        "aud_1",
        "--enabled",
        "true",
        "--title",
        "Release notes",
        "--canonical-url",
        "https://example.com/feed.xml",
        "--entry-limit",
        "25",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "audience_feed", audience_id: "aud_1", enabled: true });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/audiences/aud_1/feed");
    expect(captured?.init?.method).toBe("PATCH");
    expect(await readJsonBody(captured?.init)).toEqual({
      enabled: true,
      title: "Release notes",
      canonical_url: "https://example.com/feed.xml",
      entry_limit: 25,
    });
  });

  test("rejects non-integer and out-of-range feed entry limits", async () => {
    for (const [value, message] of [
      ["10.5", "--entry-limit must be an integer."],
      ["9", "--entry-limit must be between 10 and 100."],
      ["101", "--entry-limit must be between 10 and 100."],
    ] as const) {
      const stderr = createOutput();
      const code = await runCli(["audiences", "feed", "update", "aud_1", "--entry-limit", value], {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
      });
      expect(code).toBe(1);
      expect(stderr.text()).toContain(message);
    }
  });

  test("rotates and revokes audience feed URLs", async () => {
    const paths: string[] = [];
    const methods: string[] = [];
    const headers: Headers[] = [];

    for (const action of ["rotate", "revoke"]) {
      const code = await runCli(
        ["audiences", "feed", action, "aud_1", "--idempotency-key", `feed-${action}`],
        {
          stdout: createOutput().out,
          env: { SHIPMAIL_API_KEY: "sm_live_test" },
          fetch: stubFetch(async (input, init) => {
            paths.push(new URL(String(input)).pathname);
            methods.push(init?.method ?? "");
            headers.push(headersFrom(init));
            return jsonResponse({
              object: "audience_feed",
              audience_id: "aud_1",
              enabled: true,
            });
          }),
        },
      );
      expect(code).toBe(0);
    }

    expect(paths).toEqual([
      "/api/v1/audiences/aud_1/feed/rotate",
      "/api/v1/audiences/aud_1/feed/revoke",
    ]);
    expect(methods).toEqual(["POST", "POST"]);
    expect(headers.map((value) => value.get("idempotency-key"))).toEqual([
      "feed-rotate",
      "feed-revoke",
    ]);
  });

  test("manages an audience welcome sequence", async () => {
    const calls: { path: string; method: string; body: unknown }[] = [];
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          calls.push({
            path: new URL(String(input)).pathname,
            method: init?.method ?? "GET",
            body: init?.body ? await readJsonBody(init) : null,
          });
          return jsonResponse({ object: "welcome_sequence", audience_id: "aud_1" });
        }),
      });

    expect(await run(["audiences", "welcome", "get", "aud_1"])).toBe(0);
    expect(await run(["audiences", "welcome", "enable", "aud_1"])).toBe(0);
    expect(
      await run([
        "audiences",
        "welcome",
        "add-step",
        "aud_1",
        "--subject",
        "Welcome",
        "--markdown",
        "# Hello",
        "--wait-minutes",
        "60",
        "--condition",
        "clicked",
      ]),
    ).toBe(0);
    expect(
      await run([
        "audiences",
        "welcome",
        "update-step",
        "aud_1",
        "nwswstp_1",
        "--wait-minutes",
        "0",
        "--condition",
        "everyone",
      ]),
    ).toBe(0);
    expect(await run(["audiences", "welcome", "remove-step", "aud_1", "nwswstp_1"])).toBe(0);

    expect(calls).toEqual([
      { path: "/api/v1/audiences/aud_1/welcome-sequence", method: "GET", body: null },
      {
        path: "/api/v1/audiences/aud_1/welcome-sequence",
        method: "PATCH",
        body: { enabled: true },
      },
      {
        path: "/api/v1/audiences/aud_1/welcome-sequence/steps",
        method: "POST",
        body: {
          subject: "Welcome",
          content_markdown: "# Hello",
          wait_minutes: 60,
          condition: "clicked",
        },
      },
      {
        path: "/api/v1/audiences/aud_1/welcome-sequence/steps/nwswstp_1",
        method: "PATCH",
        body: { wait_minutes: 0, condition: null },
      },
      {
        path: "/api/v1/audiences/aud_1/welcome-sequence/steps/nwswstp_1",
        method: "DELETE",
        body: null,
      },
    ]);
  });

  test("manages audience segments", async () => {
    const calls: { path: string; method: string; body: unknown; key: string | null }[] = [];
    const definition = {
      match: "all",
      rules: [{ kind: "merge_field", field: "role", operator: "equals", value: "founder" }],
    };
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          const method = init?.method ?? "GET";
          calls.push({
            path: new URL(String(input)).pathname,
            method,
            body: init?.body ? await readJsonBody(init) : null,
            key: new Headers(init?.headers).get("idempotency-key"),
          });
          if (method === "DELETE") return new Response(null, { status: 204 });
          return jsonResponse({ object: "segment", id: "nwsseg_1" });
        }),
      });

    expect(await run(["audiences", "segments", "list", "aud_1"])).toBe(0);
    expect(
      await run([
        "audiences",
        "segments",
        "create",
        "aud_1",
        "--name",
        "Founders",
        "--definition",
        JSON.stringify(definition),
        "--idempotency-key",
        "seg-create",
      ]),
    ).toBe(0);
    expect(await run(["audiences", "segments", "get", "aud_1", "nwsseg_1"])).toBe(0);
    expect(
      await run(["audiences", "segments", "update", "aud_1", "nwsseg_1", "--name", "All founders"]),
    ).toBe(0);
    expect(await run(["audiences", "segments", "delete", "aud_1", "nwsseg_1"])).toBe(0);

    expect(calls).toEqual([
      { path: "/api/v1/audiences/aud_1/segments", method: "GET", body: null, key: null },
      {
        path: "/api/v1/audiences/aud_1/segments",
        method: "POST",
        body: { name: "Founders", definition },
        key: "seg-create",
      },
      { path: "/api/v1/audiences/aud_1/segments/nwsseg_1", method: "GET", body: null, key: null },
      {
        path: "/api/v1/audiences/aud_1/segments/nwsseg_1",
        method: "PATCH",
        body: { name: "All founders" },
        key: null,
      },
      {
        path: "/api/v1/audiences/aud_1/segments/nwsseg_1",
        method: "DELETE",
        body: null,
        key: null,
      },
    ]);
  });

  test("refuses a segment update without fields or with a malformed definition", async () => {
    let requests = 0;
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        stderr: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => {
          requests += 1;
          return jsonResponse({});
        }),
      });

    expect(await run(["audiences", "segments", "update", "aud_1", "nwsseg_1"])).not.toBe(0);
    expect(
      await run([
        "audiences",
        "segments",
        "create",
        "aud_1",
        "--name",
        "Founders",
        "--definition",
        '{"match":"some","rules":[]}',
      ]),
    ).not.toBe(0);
    expect(requests).toBe(0);
  });

  test("sends newsletter Markdown as content_markdown", async () => {
    let body: unknown = null;
    const code = await runCli(
      ["newsletters", "update", "nws_1", "--markdown", "## Hi\n\n:::callout\nNote\n:::"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (_input, init) => {
          body = await readJsonBody(init);
          return jsonResponse({ object: "newsletter", id: "nws_1" });
        }),
      },
    );
    expect(code).toBe(0);
    expect(body).toEqual({ content_markdown: "## Hi\n\n:::callout\nNote\n:::" });
  });

  test("fetches audience feed settings", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["audiences", "feed", "get", "aud_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "audience_feed", audience_id: "aud_1", enabled: true });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/audiences/aud_1/feed");
    expect(captured?.init?.method ?? "GET").toBe("GET");
    expect(JSON.parse(stdout.text()).audience_id).toBe("aud_1");
  });

  test("rejects a feed update without settings", async () => {
    const stderr = createOutput();

    const code = await runCli(["audiences", "feed", "update", "aud_1"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide at least one feed setting to update.");
  });

  test("rejects an unknown audiences feed action", async () => {
    const stderr = createOutput();

    const code = await runCli(["audiences", "feed", "enable", "aud_1"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Unknown audiences feed command.");
  });

  test("adds a subscriber to an audience", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["audiences", "subscribers", "add", "aud_1", "jane@example.com", "--name", "Jane"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ email_address: "jane@example.com", outcome: "created" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/audiences/aud_1/subscribers");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      email_address: "jane@example.com",
      display_name: "Jane",
    });
    expect(JSON.parse(stdout.text()).outcome).toBe("created");
  });

  test("checks a batch of subscribers with --dry-run", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "audiences",
        "subscribers",
        "add-batch",
        "aud_1",
        "jane@example.com",
        "alex@gamil.com",
        "--consent-source",
        "Signup form",
        "--dry-run",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            dry_run: true,
            results: [
              { email_address: "jane@example.com", outcome: "created" },
              {
                email_address: "alex@gamil.com",
                outcome: "skipped_invalid",
                reason: "typo",
                suggestion: "alex@gmail.com",
              },
            ],
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/audiences/aud_1/subscribers/batch");
    expect(await readJsonBody(captured?.init)).toEqual({
      subscribers: [
        { email_address: "jane@example.com", consent_source: "Signup form" },
        { email_address: "alex@gamil.com", consent_source: "Signup form" },
      ],
      dry_run: true,
    });
    expect(JSON.parse(stdout.text()).results[1].suggestion).toBe("alex@gmail.com");
  });

  test("adds a batch of subscribers from --subscribers JSON", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "audiences",
        "subscribers",
        "add-batch",
        "aud_1",
        "--subscribers",
        '[{"email_address":"jane@example.com","display_name":"Jane","merge_fields":{"plan":"pro"}}]',
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            results: [{ email_address: "jane@example.com", outcome: "created" }],
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({
      subscribers: [
        { email_address: "jane@example.com", display_name: "Jane", merge_fields: { plan: "pro" } },
      ],
    });
  });

  test("refuses --subscribers that is not an array of subscriber objects", async () => {
    const stderr = createOutput();
    const code = await runCli(
      ["audiences", "subscribers", "add-batch", "aud_1", "--subscribers", '[{"email":"a@b.co"}]'],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--subscribers must be a JSON array");
  });

  test("unsubscribes a subscriber from one audience with --scope audience", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["audiences", "subscribers", "unsubscribe", "aud_1", "audmem_1", "--scope", "audience"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "subscriber", id: "audmem_1", status: "unsubscribed" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe(
      "https://shipmail.to/api/v1/audiences/aud_1/subscribers/audmem_1/unsubscribe",
    );
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({ scope: "audience" });
  });

  test("refuses an unknown unsubscribe scope", async () => {
    const stderr = createOutput();
    let called = false;
    const code = await runCli(
      ["audiences", "subscribers", "unsubscribe", "aud_1", "audmem_1", "--scope", "all"],
      {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({});
        }),
      },
    );
    expect(code).not.toBe(0);
    expect(called).toBe(false);
    expect(stderr.text()).toContain("scope");
  });

  test("resubscribes a subscriber with consent source", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "audiences",
        "subscribers",
        "resubscribe",
        "aud_1",
        "audmem_1",
        "--consent-source",
        "Signup form",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "subscriber", id: "audmem_1", status: "subscribed" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe(
      "https://shipmail.to/api/v1/audiences/aud_1/subscribers/audmem_1/resubscribe",
    );
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({ consent_source: "Signup form" });
    expect(JSON.parse(stdout.text()).status).toBe("subscribed");
  });

  test("resends the confirmation email to chosen pending subscribers", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "audiences",
        "subscribers",
        "resend-confirmation",
        "aud_1",
        "--subscriber",
        "audmem_1",
        "--subscriber",
        "audmem_2",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "confirmation_resend",
            audience_id: "aud_1",
            sent: 2,
            failed: 0,
            skipped: {
              not_found: 0,
              not_pending: 0,
              too_old: 0,
              resend_limit: 0,
              recently_sent: 0,
            },
            remaining: 0,
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe(
      "https://shipmail.to/api/v1/audiences/aud_1/subscribers/resend-confirmation",
    );
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      subscriber_ids: ["audmem_1", "audmem_2"],
    });
    expect(JSON.parse(stdout.text()).sent).toBe(2);
  });

  test("resends the confirmation email to every eligible pending subscriber", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(["audiences", "subscribers", "resend-confirmation", "aud_1"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "confirmation_resend", sent: 0 });
      }),
    });

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({});
  });

  test("runs generic authenticated API requests", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["api", "POST", "/mailboxes", "--data", '{"domain_id":"dom_123","address":"hello"}'],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "mailbox", id: "mbx_123" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/mailboxes");
    expect(captured?.init?.method).toBe("POST");
    expect(headersFrom(captured?.init).get("authorization")).toBe("Bearer sm_test");
    expect(await readJsonBody(captured?.init)).toEqual({
      domain_id: "dom_123",
      address: "hello",
    });
    expect(JSON.parse(stdout.text())).toEqual({ object: "mailbox", id: "mbx_123" });
  });

  test("gives generic API requests a timeout", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(["api", "GET", "/domains"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ data: [] });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  test("refuses a base URL outside https://*.shipmail.to", async () => {
    for (const baseUrl of ["http://shipmail.to/api/v1", "https://shipmail.to.evil.test/api/v1"]) {
      const stderr = createOutput();
      let called = false;

      const code = await runCli(["domains", "list"], {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: baseUrl },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({ data: [] });
        }),
      });

      expect(code).toBe(1);
      expect(called).toBe(false);
      expect(stderr.text()).toContain("SHIPMAIL_ALLOW_INSECURE_BASE_URL=1");
    }
  });

  test("allows a development base URL when explicitly permitted", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["api", "GET", "/domains", "--base-url", "http://localhost:3000/api/v1/"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_ALLOW_INSECURE_BASE_URL: "1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ data: [] });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.toString()).toBe("http://localhost:3000/api/v1/domains");
  });

  test("rejects JSON inputs with the wrong shape before calling the API", async () => {
    const cases: readonly { readonly args: readonly string[]; readonly message: string }[] = [
      {
        args: [
          "newsletters",
          "create",
          "--audience-id",
          "aud_1",
          "--sender-identity-id",
          "sid_1",
          "--name",
          "Launch",
          "--subject",
          "Hello",
          "--blocks",
          '[{"type":"marquee","text":"hi"}]',
        ],
        message: "Every --blocks item must be an object whose type is one of",
      },
      {
        args: ["automations", "create", "--name", "Brief", "--definition", '{"trigger":{}}'],
        message: "--definition must be a JSON object with trigger",
      },
      {
        args: [
          "messages",
          "send",
          "--from",
          "a@example.com",
          "--to",
          "b@example.com",
          "--subject",
          "Hi",
          "--text",
          "Hi",
          "--metadata",
          '{"nested":{"a":1}}',
        ],
        message: "--metadata must be a JSON object of string, number, boolean or null values",
      },
    ];

    for (const { args, message } of cases) {
      const stderr = createOutput();
      let called = false;

      const code = await runCli(args, {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_test" },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({});
        }),
      });

      expect(called).toBe(false);
      expect(code).toBe(1);
      expect(stderr.text()).toContain(message);
    }
  });

  test("suspends and resumes a mailbox", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "mailbox", id: "mbx_123", suspension_reasons: [] });
    });

    expect(
      await runCli(["mailboxes", "suspend", "mbx_123"], { stdout: stdout.out, env, fetch }),
    ).toBe(0);
    expect(
      await runCli(["mailboxes", "resume", "mbx_123"], { stdout: stdout.out, env, fetch }),
    ).toBe(0);
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/v1/mailboxes/mbx_123/suspend",
      "/v1/mailboxes/mbx_123/resume",
    ]);
    expect(requests.every((request) => request.init?.method === "POST")).toBe(true);
  });

  test("stages a mailbox attachment from raw file bytes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-stage-"));
    try {
      const file = join(dir, "invoice.pdf");
      writeFileSync(file, new Uint8Array([1, 2, 3, 4]));
      const stdout = createOutput();
      let captured: CapturedRequest | undefined;

      const code = await runCli(
        ["mailboxes", "stage-attachment", "mbx_123", file, "--content-type", "application/pdf"],
        {
          stdout: stdout.out,
          env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
          fetch: stubFetch(async (input, init) => {
            captured = { url: new URL(String(input)), init };
            return jsonResponse(
              {
                object: "staged_attachment",
                id: "sat_123",
                mailbox_id: "mbx_123",
                filename: "invoice.pdf",
                content_type: "application/pdf",
                size: 4,
                sha256: "a".repeat(64),
                expires_at: "2026-07-25T12:00:00.000Z",
              },
              { status: 201 },
            );
          }),
        },
      );

      expect(code).toBe(0);
      expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/staged-attachments");
      expect(captured?.url.searchParams.get("filename")).toBe("invoice.pdf");
      expect(captured?.init?.method).toBe("POST");
      expect(headersFrom(captured?.init).get("content-type")).toBe("application/pdf");
      expect(
        Array.from(new Uint8Array(await new Response(captured?.init?.body).arrayBuffer())),
      ).toEqual([1, 2, 3, 4]);
      expect(JSON.parse(stdout.text()).id).toBe("sat_123");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("prepares a signed component upload from local file metadata", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-prepare-upload-"));
    try {
      const file = join(dir, "invoice.pdf");
      writeFileSync(file, new Uint8Array([1, 2, 3, 4]));
      const stdout = createOutput();
      let captured: CapturedRequest | undefined;

      const code = await runCli(
        [
          "mailboxes",
          "prepare-attachment-upload",
          "mbx_123",
          file,
          "--content-type",
          "application/pdf",
        ],
        {
          stdout: stdout.out,
          env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
          fetch: stubFetch(async (input, init) => {
            captured = { url: new URL(String(input)), init };
            return jsonResponse(
              {
                object: "staged_attachment_upload",
                mailbox_id: "mbx_123",
                filename: "invoice.pdf",
                content_type: "application/pdf",
                size: 4,
                sha256: "a".repeat(64),
                upload_url: "https://shipmail.to/api/v1/staged-attachment-uploads/token",
                expires_at: "2026-07-24T12:05:00.000Z",
              },
              { status: 201 },
            );
          }),
        },
      );

      expect(code).toBe(0);
      expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/staged-attachment-upload-tokens");
      expect(headersFrom(captured?.init).has("idempotency-key")).toBe(false);
      expect(await readJsonBody(captured?.init)).toMatchObject({
        filename: "invoice.pdf",
        content_type: "application/pdf",
        size: 4,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(JSON.parse(stdout.text()).object).toBe("staged_attachment_upload");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("lists, updates, and cancels scheduled messages", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      const request = { url: new URL(String(input)), init };
      requests.push(request);
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (request.url.pathname.endsWith("/scheduled-messages")) {
        return jsonResponse({ object: "scheduled_message_list", data: [], total: 0 });
      }
      return jsonResponse({
        object: "scheduled_message",
        id: "msg_123",
        scheduled_message_id: "sch_123",
        kind: "scheduled",
      });
    });

    expect(
      await runCli(
        [
          "scheduled-messages",
          "list",
          "--include-held",
          "--include-cancelled",
          "--search",
          "invoice",
          "--limit",
          "20",
        ],
        { stdout: stdout.out, env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(
        [
          "scheduled-messages",
          "update",
          "msg_123",
          "--to",
          "customer@example.net",
          "--subject",
          "Invoice",
          "--text",
          "Attached",
          "--scheduled-at",
          "2026-08-02T08:00:00.000Z",
          "--cancel-if-replied",
          "false",
          "--staged-attachment-id",
          "sat_123",
        ],
        { stdout: stdout.out, env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(["scheduled-messages", "cancel", "msg_123"], {
        stdout: stdout.out,
        env,
        fetch,
      }),
    ).toBe(0);

    expect(requests.map((request) => request.init?.method)).toEqual(["GET", "PATCH", "DELETE"]);
    expect(requests[0]?.url.searchParams.get("include_held")).toBe("true");
    expect(requests[0]?.url.searchParams.get("include_cancelled")).toBe("true");
    expect(await readJsonBody(requests[1]?.init)).toMatchObject({
      staged_attachment_ids: ["sat_123"],
      cancel_if_replied: false,
      subject: "Invoice",
    });
  });

  test("lists, adds, and removes mailbox forwarding", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      const request = { url: new URL(String(input)), init };
      requests.push(request);
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse({ object: "mailbox_forwarding_list", data: [] });
    });

    await runCli(["mailboxes", "forwarding", "mbx_123"], { stdout: stdout.out, env, fetch });
    await runCli(
      [
        "mailboxes",
        "forwarding-add",
        "mbx_123",
        "--destination",
        "owner@example.net",
        "--sender",
        "newsletter@example.com",
        "--recipient",
        "nabeel@example.com",
      ],
      { stdout: stdout.out, env, fetch },
    );
    await runCli(["mailboxes", "forwarding-remove", "mbx_123", "fwd_0123456789abcdefghjkmnpq"], {
      stdout: stdout.out,
      env,
      fetch,
    });

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/mailboxes/mbx_123/forwarding",
      "POST /v1/mailboxes/mbx_123/forwarding",
      "DELETE /v1/mailboxes/mbx_123/forwarding/fwd_0123456789abcdefghjkmnpq",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      destination: "owner@example.net",
      sender: "newsletter@example.com",
      recipient: "nabeel@example.com",
    });
  });

  test("adds a forwarding destination only for inbox rules", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "mailbox_forwarding", rules_only: true });
    });

    await runCli(
      [
        "mailboxes",
        "forwarding-add",
        "mbx_123",
        "--destination",
        "accountant@example.net",
        "--rules-only",
      ],
      { stdout: stdout.out, env, fetch },
    );

    expect(await readJsonBody(requests[0]?.init)).toEqual({
      destination: "accountant@example.net",
      sender: null,
      recipient: null,
      rules_only: true,
    });
  });

  test("passes --skip-automated to forwarding-add only when set", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "mailbox_forwarding", skip_automated: false });
    });
    const add = (extra: readonly string[]) =>
      runCli(
        ["mailboxes", "forwarding-add", "mbx_123", "--destination", "me@yahoo.example", ...extra],
        { stdout: stdout.out, env, fetch },
      );

    await add(["--skip-automated", "false"]);
    await add([]);

    expect(await readJsonBody(requests[0]?.init)).toEqual({
      destination: "me@yahoo.example",
      sender: null,
      recipient: null,
      skip_automated: false,
    });
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      destination: "me@yahoo.example",
      sender: null,
      recipient: null,
    });
  });
  test("lists, adds, and removes mailbox aliases", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse({ object: "mailbox_alias_list", data: [] });
    });

    await runCli(["mailboxes", "aliases", "mbx_123"], { stdout: stdout.out, env, fetch });
    await runCli(
      [
        "mailboxes",
        "alias-add",
        "mbx_123",
        "--address",
        "sales",
        "--domain-id",
        "dom_456",
        "--idempotency-key",
        "alias-sales",
      ],
      { stdout: stdout.out, env, fetch },
    );
    await runCli(["mailboxes", "alias-remove", "mbx_123", "als_1"], {
      stdout: stdout.out,
      env,
      fetch,
    });

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/mailboxes/mbx_123/aliases",
      "POST /v1/mailboxes/mbx_123/aliases",
      "DELETE /v1/mailboxes/mbx_123/aliases/als_1",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      address: "sales",
      domain_id: "dom_456",
    });
    expect(new Headers(requests[1]?.init?.headers).get("idempotency-key")).toBe("alias-sales");
  });

  test("lists mailbox rules", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({
        object: "mailbox_rules",
        mailbox_id: "mbx_123",
        address: "hello@example.com",
        rules: [],
        folders: [],
      });
    });

    expect(
      await runCli(["mailboxes", "rules", "mbx_123"], { stdout: stdout.out, env, fetch }),
    ).toBe(0);
    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/mailboxes/mbx_123/rules",
    ]);
  });

  test("gets and updates mailbox delivery routing", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({
        object: "mailbox_delivery_routing",
        mailbox_id: "mbx_source",
        source_address: "sales@example.com",
        mode: "round_robin",
        destination_mailbox_ids: ["mbx_a", "mbx_b"],
        fallback_mailbox_id: "mbx_fallback",
        activation_state: "pending",
        activation_error: null,
        destinations: [],
      });
    });

    expect(
      await runCli(["mailboxes", "delivery-routing", "mbx_source"], {
        stdout: stdout.out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(
      await runCli(
        [
          "mailboxes",
          "delivery-routing-set",
          "mbx_source",
          "--mode",
          "round-robin",
          "--destination-mailbox-id",
          "mbx_a",
          "--destination-mailbox-id",
          "mbx_b",
          "--fallback-mailbox-id",
          "mbx_fallback",
        ],
        { stdout: stdout.out, env, fetch },
      ),
    ).toBe(0);

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/mailboxes/mbx_source/delivery-routing",
      "PATCH /v1/mailboxes/mbx_source/delivery-routing",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      mode: "round_robin",
      destination_mailbox_ids: ["mbx_a", "mbx_b"],
      fallback_mailbox_id: "mbx_fallback",
    });
  });

  test("creates and reads a mailbox export", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({
        object: "mailbox_export",
        id: "mbexp_0123456789abcdefghjkmnpq",
        status: "completed",
      });
    });

    expect(
      await runCli(["mailboxes", "export", "mbx_123"], { stdout: stdout.out, env, fetch }),
    ).toBe(0);
    expect(
      await runCli(["mailboxes", "export-status", "mbx_123", "mbexp_0123456789abcdefghjkmnpq"], {
        stdout: stdout.out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "POST /v1/mailboxes/mbx_123/exports",
      "GET /v1/mailboxes/mbx_123/exports/mbexp_0123456789abcdefghjkmnpq",
    ]);
  });

  test("sets up transactional domains", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (init?.method === "GET" && new URL(String(input)).pathname.endsWith("domains")) {
        return jsonResponse({ object: "list", data: [] });
      }
      return jsonResponse({ object: "transactional_domain", id: "txdom_123" });
    });

    for (const args of [
      ["transactional-domains", "list"],
      ["transactional-domains", "create", "--root-domain", "example.com", "--subdomain", "mail"],
      ["transactional-domains", "get", "txdom_123"],
      ["transactional-domains", "verify", "txdom_123"],
      ["transactional-domains", "delete", "txdom_123"],
    ]) {
      await runCli(args, { stdout: stdout.out, env, fetch });
    }

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/transactional-domains",
      "POST /v1/transactional-domains",
      "GET /v1/transactional-domains/txdom_123",
      "POST /v1/transactional-domains/txdom_123/verify",
      "DELETE /v1/transactional-domains/txdom_123",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      root_domain: "example.com",
      subdomain: "mail",
    });
  });

  test("lists, creates, gets, and updates transactional senders", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "GET" && new URL(String(input)).pathname.endsWith("senders")) {
        return jsonResponse({ object: "list", data: [] });
      }
      return jsonResponse({ object: "transactional_sender", id: "txbind_123" });
    });

    for (const args of [
      ["transactional-senders", "list", "--domain-id", "txdom_123"],
      [
        "transactional-senders",
        "create",
        "--domain-id",
        "txdom_123",
        "--mailbox-id",
        "mbx_123",
        "--local-part",
        "hello",
        "--display-name",
        "Acme",
      ],
      ["transactional-senders", "get", "txbind_123"],
      [
        "transactional-senders",
        "update",
        "txbind_123",
        "--state",
        "disabled",
        "--refuse-disposable",
        "true",
      ],
    ]) {
      await runCli(args, { stdout: stdout.out, env, fetch });
    }

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/transactional-senders",
      "POST /v1/transactional-senders",
      "GET /v1/transactional-senders/txbind_123",
      "PATCH /v1/transactional-senders/txbind_123",
    ]);
    expect(requests[0]?.url.searchParams.get("domain_id")).toBe("txdom_123");
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      domain_id: "txdom_123",
      mailbox_id: "mbx_123",
      local_part: "hello",
      display_name: "Acme",
    });
    expect(await readJsonBody(requests[3]?.init)).toEqual({
      state: "disabled",
      refuse_disposable: true,
    });
  });

  test("refuses a transactional sender update with nothing to change", async () => {
    const stderr = createOutput();
    const fetch = stubFetch(async () => jsonResponse({}));

    const code = await runCli(["transactional-senders", "update", "txbind_123"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
      fetch,
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide --state, --mailbox-id or --refuse-disposable.");
  });

  test("lists, creates, and revokes SMTP credentials", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (init?.method === "POST") {
        return jsonResponse(
          { object: "smtp_credential", id: "smtpc_123", password: "once" },
          { status: 201 },
        );
      }
      return jsonResponse({ object: "list", data: [] });
    });

    await runCli(["smtp-credentials", "list", "--from", "notifications@notify.example.com"], {
      stdout: stdout.out,
      env,
      fetch,
    });
    await runCli(
      [
        "smtp-credentials",
        "create",
        "--from",
        "notifications@notify.example.com",
        "--name",
        "Supabase Auth",
      ],
      { stdout: stdout.out, env, fetch },
    );
    await runCli(["smtp-credentials", "revoke", "smtpc_123"], {
      stdout: stdout.out,
      env,
      fetch,
    });

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/smtp-credentials",
      "POST /v1/smtp-credentials",
      "DELETE /v1/smtp-credentials/smtpc_123",
    ]);
    expect(requests[0]?.url.searchParams.get("from")).toBe("notifications@notify.example.com");
    expect(headersFrom(requests[1]?.init).get("idempotency-key")).toBeNull();
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      from: "notifications@notify.example.com",
      name: "Supabase Auth",
    });
  });

  test("lists, creates, and revokes mailbox app passwords", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (init?.method === "POST") {
        return jsonResponse({ object: "mailbox_app_password", id: "appwd_123", secret: "once" });
      }
      return jsonResponse({ object: "list", data: [] });
    });

    await runCli(["mailboxes", "app-passwords", "list", "mbx_123"], {
      stdout: stdout.out,
      env,
      fetch,
    });
    await runCli(
      [
        "mailboxes",
        "app-passwords",
        "create",
        "mbx_123",
        "--name",
        "Desktop mail",
        "--expires-at",
        "2026-10-01T00:00:00Z",
        "--allowed-cidr",
        "203.0.113.0/24",
        "--allowed-cidr",
        "2001:db8::/32",
      ],
      { stdout: stdout.out, env, fetch },
    );
    await runCli(["mailboxes", "app-passwords", "revoke", "mbx_123", "appwd_123"], {
      stdout: stdout.out,
      env,
      fetch,
    });

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "GET /v1/mailboxes/mbx_123/app-passwords",
      "POST /v1/mailboxes/mbx_123/app-passwords",
      "DELETE /v1/mailboxes/mbx_123/app-passwords/appwd_123",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      name: "Desktop mail",
      expires_at: "2026-10-01T00:00:00Z",
      allowed_cidrs: ["203.0.113.0/24", "2001:db8::/32"],
    });

    await runCli(
      [
        "mailboxes",
        "app-passwords",
        "create",
        "mbx_123",
        "--name",
        "Printer",
        "--expires-at",
        "none",
      ],
      { stdout: stdout.out, env, fetch },
    );
    expect(await readJsonBody(requests[3]?.init)).toEqual({ name: "Printer", expires_at: null });
  });

  test("maps domain search to the SDK resource", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["domains", "search", "acme"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ results: [] });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://api.shipmail.to/v1/domains/search");
    expect(captured?.init?.method).toBe("POST");
    expect(headersFrom(captured?.init).get("authorization")).toBe("Bearer sm_test");
    expect(await readJsonBody(captured?.init)).toEqual({ keyword: "acme" });
    expect(JSON.parse(stdout.text())).toEqual({ results: [] });
  });

  test("gets live domain DNS records through the SDK resource", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["domains", "dns-records", "dom_123"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "dns_record_set", domain_id: "dom_123", records: [] });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/domains/dom_123/dns-records");
    expect(captured?.init?.method).toBe("GET");
  });

  const domainHealth = {
    object: "domain_health",
    domain_id: "dom_123",
    domain: "example.com",
    generated_at: "2026-10-18T12:00:00.000Z",
    dns: {
      mx: true,
      spf: true,
      dkim: true,
      dmarc: false,
      last_checked_at: "2026-10-18T06:00:00.000Z",
    },
    blocklist: { list: "spamhaus_dbl", listed: false, listed_since: null },
    delivery: {
      since: "2026-09-18T12:00:00.000Z",
      until: "2026-10-18T12:00:00.000Z",
      recipients: 3,
      delivered: 2,
      bounced: 1,
      deferred: 0,
      complained: 0,
      failed: 0,
      suppressed: 0,
      queued: 0,
      sent: 0,
      delivery_rate: 66.7,
      providers: [
        {
          provider: "google",
          recipients: 2,
          delivered: 2,
          bounced: 0,
          deferred: 0,
          complained: 0,
          delivery_rate: 100,
        },
        {
          provider: "other",
          recipients: 1,
          delivered: 0,
          bounced: 1,
          deferred: 0,
          complained: 0,
          delivery_rate: 0,
        },
      ],
    },
  };

  test("prints domain health for a person", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["domains", "health", "dom_123"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse(domainHealth);
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/domains/dom_123/health");
    expect(captured?.init?.method).toBe("GET");
    expect(stdout.text()).toBe(
      [
        "example.com (dom_123)",
        "",
        "DNS (checked 2026-10-18T06:00:00.000Z)",
        "  MX    pass",
        "  SPF   pass",
        "  DKIM  pass",
        "  DMARC fail",
        "",
        "Spamhaus DBL: not listed",
        "",
        "Delivery, last 30 days: 66.7% delivered",
        "  3 recipients: 2 delivered, 1 bounced, 0 deferred, 0 complained",
        "  Gmail   100% delivered, 2 recipients, 0 bounced, 0 deferred, 0 complained",
        "  Other   0% delivered, 1 recipient, 1 bounced, 0 deferred, 0 complained",
        "",
      ].join("\n"),
    );
  });

  test("prints raw domain health JSON with --json", async () => {
    const stdout = createOutput();
    const code = await runCli(["domains", "health", "dom_123", "--json"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async () => jsonResponse(domainHealth)),
    });

    expect(code).toBe(0);
    expect(JSON.parse(stdout.text())).toEqual(domainHealth);
  });

  test("creates a mailbox with an explicit password", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "mailboxes",
        "create",
        "--domain-id",
        "dom_123",
        "--address",
        "hello",
        "--password",
        "StrongPass123",
        "--display-name",
        "Hello",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "mailbox", id: "mbx_123" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/mailboxes");
    expect(await readJsonBody(captured?.init)).toEqual({
      domain_id: "dom_123",
      address: "hello",
      password: "StrongPass123",
      display_name: "Hello",
    });
  });

  test("reads a mailbox password from a file and removes one trailing newline", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-cli-password-"));
    const passwordFile = join(dir, "password.txt");
    writeFileSync(passwordFile, "StrongPass123\n");
    try {
      const stdout = createOutput();
      let captured: CapturedRequest | undefined;
      const code = await runCli(
        [
          "mailboxes",
          "create",
          "--domain-id",
          "dom_123",
          "--address",
          "hello",
          "--password-file",
          passwordFile,
        ],
        {
          stdout: stdout.out,
          env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
          fetch: stubFetch(async (input, init) => {
            captured = { url: new URL(String(input)), init };
            return jsonResponse({ object: "mailbox", id: "mbx_123" }, { status: 201 });
          }),
        },
      );

      expect(code).toBe(0);
      expect(await readJsonBody(captured?.init)).toEqual({
        domain_id: "dom_123",
        address: "hello",
        password: "StrongPass123",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("rejects mailbox creation without a password source", async () => {
    const stderr = createOutput();
    const code = await runCli(
      ["mailboxes", "create", "--domain-id", "dom_123", "--address", "hello"],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Missing --password, --password-file, or --generate-password.");
  });

  test("requests a server-generated mailbox password", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "mailboxes",
        "create",
        "--domain-id",
        "dom_123",
        "--address",
        "hello",
        "--generate-password",
      ],
      {
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "mailbox", id: "mbx_123" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({
      domain_id: "dom_123",
      address: "hello",
      generate_password: true,
    });
  });

  test("sends and looks up messages with durable client correlation", async () => {
    const stdout = createOutput();
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      const request = { url: new URL(String(input)), init };
      requests.push(request);
      if (request.url.pathname === "/v1/messages" && init?.method === "POST") {
        return jsonResponse({ object: "message", id: "msg_123", client_reference: "crm-123" });
      }
      return jsonResponse({
        data: [{ object: "message", id: "msg_123", client_reference: "crm-123" }],
        pagination: { next_cursor: null, has_more: false, limit: 25 },
      });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(
        [
          "messages",
          "send",
          "--mailbox-id",
          "mbx_123",
          "--to",
          "user@example.com",
          "--subject",
          "Hello",
          "--text",
          "Hi",
          "--track-reply",
          "--add-signature",
          "--client-reference",
          "crm-123",
          "--metadata",
          '{"campaign":"onboarding"}',
          "--source-rfc-message-id",
          "<crm-123@example.com>",
          "--header",
          "X-CRM-ID: crm-123",
        ],
        { stdout: stdout.out, env, fetch },
      ),
    ).toBe(0);
    expect(await readJsonBody(requests[0]?.init)).toMatchObject({
      client_reference: "crm-123",
      metadata: { campaign: "onboarding" },
      source_rfc_message_id: "<crm-123@example.com>",
      headers: [{ name: "X-CRM-ID", value: "crm-123" }],
      track_reply: true,
      add_signature: true,
    });

    expect(
      await runCli(["messages", "list", "--client-reference", "crm-123"], {
        stdout: stdout.out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(requests[1]?.url.searchParams.get("client_reference")).toBe("crm-123");
    expect(requests[1]?.url.searchParams.get("mailbox_id")).toBeNull();
  });

  test("passes reply cancellation on messages reply", async () => {
    const scheduledAt = "2026-08-02T08:00:00.000Z";
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "messages",
        "reply",
        "msg_123",
        "--to",
        "user@example.com",
        "--text",
        "Hello",
        "--scheduled-at",
        scheduledAt,
        "--cancel-if-replied",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "message", id: "msg_scheduled" });
        }),
      },
    );
    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toMatchObject({
      scheduled_at: scheduledAt,
      cancel_if_replied: true,
    });
  });

  test("rejects reply cancellation on a new message before sending it", async () => {
    const stderr = createOutput();
    let requests = 0;
    const fetch = stubFetch(() => {
      requests += 1;
      return jsonResponse({ id: "msg_new" });
    });
    const code = await runCli(
      [
        "messages",
        "send",
        "--mailbox-id",
        "mbx_123",
        "--to",
        "user@example.com",
        "--subject",
        "Hello",
        "--text",
        "Hello",
        "--scheduled-at",
        "2026-08-02T08:00:00.000Z",
        "--cancel-if-replied",
      ],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_test" }, fetch },
    );

    expect(code).not.toBe(0);
    expect(stderr.text()).toContain("Use --cancel-if-replied with messages reply.");
    expect(requests).toBe(0);
  });

  test.each([true, false])("updates only reply cancellation with %s", async (cancelIfReplied) => {
    const requests: CapturedRequest[] = [];
    const code = await runCli(
      ["scheduled-messages", "update", "msg_123", "--cancel-if-replied", String(cancelIfReplied)],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          requests.push({ url: new URL(String(input)), init });
          return jsonResponse({ object: "scheduled_message", id: "msg_123" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.init?.method).toBe("PATCH");
    expect(requests[0]?.url.pathname).toBe("/v1/scheduled-messages/msg_123");
    expect(await readJsonBody(requests[0]?.init)).toEqual({ cancel_if_replied: cancelIfReplied });
  });

  test("replies to a message with a client reference", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "messages",
        "reply",
        "msg_123",
        "--to",
        "user@example.com",
        "--text",
        "Thanks",
        "--client-reference",
        "crm-reply-123",
        "--track-reply",
        "--add-signature",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "message", id: "msg_reply" });
        }),
      },
    );
    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/messages/msg_123/reply");
    expect(await readJsonBody(captured?.init)).toMatchObject({
      to: ["user@example.com"],
      text: "Thanks",
      client_reference: "crm-reply-123",
      track_reply: true,
      add_signature: true,
    });
  });

  const heldMessage = {
    object: "held_message",
    status: "held_for_review",
    draft_id: "drf_1",
    mailbox_id: "mbx_1",
    external_recipients: ["a@client.com", "b@client.com"],
    client_reference: null,
    batch_id: null,
  } as const;
  const apiEnv = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

  test("says a held send was saved as a draft, not sent", async () => {
    const stdout = createOutput();
    const code = await runCli(
      [
        "messages",
        "send",
        "--mailbox-id",
        "mbx_1",
        "--to",
        "a@client.com",
        "--subject",
        "Hi",
        "--text",
        "Hello",
      ],
      {
        stdout: stdout.out,
        env: apiEnv,
        fetch: stubFetch(async () => jsonResponse(heldMessage, { status: 202 })),
      },
    );
    expect(code).toBe(0);
    expect(stdout.text()).toBe(
      "Held for review: saved as draft drf_1. Outside recipients: a@client.com, b@client.com\n",
    );
  });

  test("says a held reply was saved as a draft, and --json keeps the body", async () => {
    const reply = ["messages", "reply", "msg_123", "--to", "a@client.com", "--text", "Thanks"];
    const fetch = stubFetch(async () => jsonResponse(heldMessage, { status: 202 }));

    const text = createOutput();
    expect(await runCli(reply, { stdout: text.out, env: apiEnv, fetch })).toBe(0);
    expect(text.text()).toBe(
      "Held for review: saved as draft drf_1. Outside recipients: a@client.com, b@client.com\n",
    );

    const json = createOutput();
    expect(await runCli([...reply, "--json"], { stdout: json.out, env: apiEnv, fetch })).toBe(0);
    expect(JSON.parse(json.text())).toEqual(heldMessage);
  });

  test("answers a calendar invitation", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      ["messages", "invitation", "respond", "msg_123", "--response", "tentative"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "invitation_response",
            message_id: "msg_123",
            response: "tentative",
            replied: true,
            calendar_event_id: "evt_1",
          });
        }),
      },
    );
    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/v1/messages/msg_123/invitation");
    expect(await readJsonBody(captured?.init)).toEqual({ response: "tentative" });
  });

  test("refuses an invitation answer it does not know", async () => {
    const stderr = createOutput();
    const code = await runCli(
      ["messages", "invitation", "respond", "msg_123", "--response", "maybe"],
      {
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async () => jsonResponse({})),
      },
    );
    expect(code).not.toBe(0);
    expect(stderr.text()).toContain("--response must be one of");
  });

  test("lists analytics-safe messages within an update window", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "messages",
        "analytics",
        "--updated-after",
        "2026-07-01T00:00:00.000Z",
        "--updated-before",
        "2026-07-29T00:00:00.000Z",
        "--limit",
        "100",
        "--cursor",
        "cursor_123",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            data: [],
            pagination: {
              next_cursor: null,
              has_more: false,
              limit: 100,
              snapshot_at: "2026-07-29T00:00:00.000Z",
            },
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/messages/analytics");
    expect(captured?.url.searchParams.get("updated_after")).toBe("2026-07-01T00:00:00.000Z");
    expect(captured?.url.searchParams.get("updated_before")).toBe("2026-07-29T00:00:00.000Z");
    expect(captured?.url.searchParams.get("limit")).toBe("100");
    expect(captured?.url.searchParams.get("cursor")).toBe("cursor_123");
  });

  test("replies to inbox IDs within their mailbox scope", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "message", id: "msg_reply" }, { status: 201 });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(
        [
          "inbox",
          "reply-message",
          "mbx_123",
          "eml_123",
          "--to",
          "user@example.com",
          "--text",
          "Thanks",
        ],
        { env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(
        [
          "inbox",
          "reply-thread",
          "mbx_123",
          "thr_123",
          "--to",
          "user@example.com",
          "--bcc",
          "manager@example.com",
          "--text",
          "Following up",
        ],
        { env, fetch },
      ),
    ).toBe(0);

    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/v1/mailboxes/mbx_123/inbox/messages/eml_123/reply",
      "/v1/mailboxes/mbx_123/inbox/threads/thr_123/reply",
    ]);
    expect(JSON.parse(String(requests[1]?.init?.body))).toMatchObject({
      bcc: ["manager@example.com"],
    });
  });

  test("runs the versioned inbox draft and reply-scan workflow", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      const request = { url: new URL(String(input)), init };
      requests.push(request);
      if (request.url.pathname === "/v1/reply-scans") {
        return jsonResponse(
          { object: "reply_scan", id: "rsc_123", status: "completed" },
          { status: 201 },
        );
      }
      if (request.url.pathname.endsWith("/drafts")) {
        return jsonResponse(
          { object: "inbox_reply_draft", id: "drf_123", status: "draft" },
          { status: 201 },
        );
      }
      if (request.url.pathname.endsWith("/send")) {
        return jsonResponse({
          object: "inbox_reply_draft_send",
          draft_id: "drf_123",
          status: "sent",
        });
      }
      return jsonResponse({ object: "inbox_threads", data: [], pagination: {} });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(
        [
          "inbox",
          "threads",
          "mbx_123",
          "--attention-state",
          "needs_reply",
          "--after",
          "2025-07-20T00:00:00.000Z",
          "--cursor",
          "opaque_cursor",
        ],
        { env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(
        [
          "inbox",
          "draft",
          "mbx_123",
          "thr_123",
          "--expected-version",
          "7",
          "--text",
          "Thanks for the note.",
          "--reply-mode",
          "reply_all",
          "--quote-history",
        ],
        { env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(
        [
          "inbox",
          "send-draft",
          "mbx_123",
          "thr_123",
          "drf_123",
          "--archive",
          "--expected-content-sha256",
          "a".repeat(64),
        ],
        { env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(
        [
          "reply-scans",
          "create",
          "--mailbox-id",
          "mbx_123",
          "--after",
          "2025-07-20T00:00:00.000Z",
          "--before",
          "2026-07-20T00:00:00.000Z",
        ],
        { env, fetch },
      ),
    ).toBe(0);

    expect(requests[0]?.url.searchParams.get("attention_state")).toBe("needs_reply");
    expect(requests[0]?.url.searchParams.get("cursor")).toBe("opaque_cursor");
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      expected_version: 7,
      text: "Thanks for the note.",
      reply_mode: "reply_all",
      quote_history: true,
    });
    expect(await readJsonBody(requests[2]?.init)).toEqual({
      archive: true,
      expected_content_sha256: "a".repeat(64),
    });
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/v1/mailboxes/mbx_123/inbox/threads",
      "/v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts",
      "/v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts/drf_123/send",
      "/v1/reply-scans",
    ]);
    expect(await readJsonBody(requests[3]?.init)).toEqual({
      mailbox_ids: ["mbx_123"],
      after: "2025-07-20T00:00:00.000Z",
      before: "2026-07-20T00:00:00.000Z",
    });
  });

  test("lists, reads, updates and deletes reply drafts", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      if (String(input).endsWith("/drafts")) {
        return jsonResponse({ object: "list", data: [] });
      }
      return jsonResponse({ object: "inbox_reply_draft", id: "drf_123", status: "draft" });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const draftArgs = ["mbx_123", "thr_123", "drf_123"];

    expect(await runCli(["inbox", "drafts", "mbx_123", "thr_123"], { env, fetch })).toBe(0);
    expect(await runCli(["inbox", "get-draft", ...draftArgs], { env, fetch })).toBe(0);
    expect(
      await runCli(["inbox", "update-draft", ...draftArgs, "--html", "<p>Thanks.</p>"], {
        env,
        fetch,
      }),
    ).toBe(0);
    expect(
      await runCli(["inbox", "delete-draft", ...draftArgs], { stdout: stdout.out, env, fetch }),
    ).toBe(0);
    expect(await runCli(["inbox", "update-draft", ...draftArgs], { env, fetch })).toBe(1);
    expect(
      await runCli(["inbox", "update-draft", ...draftArgs, "--quote-history", "false"], {
        env,
        fetch,
      }),
    ).toBe(0);

    expect(
      requests.map((request) => `${request.init?.method ?? "GET"} ${request.url.pathname}`),
    ).toEqual([
      "GET /v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts",
      "GET /v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts/drf_123",
      "PATCH /v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts/drf_123",
      "DELETE /v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts/drf_123",
      "PATCH /v1/mailboxes/mbx_123/inbox/threads/thr_123/drafts/drf_123",
    ]);
    expect(await readJsonBody(requests[2]?.init)).toEqual({ html: "<p>Thanks.</p>" });
    expect(await readJsonBody(requests[4]?.init)).toEqual({ quote_history: false });
    expect(
      await runCli(["inbox", "update-draft", ...draftArgs, "--add-signature", "false"], {
        env,
        fetch,
      }),
    ).toBe(0);
    expect(await readJsonBody(requests[5]?.init)).toEqual({ add_signature: false });
    expect(JSON.parse(stdout.text())).toEqual({ ok: true, id: "drf_123" });
  });

  test("saves a new inbox draft without sending it", async () => {
    let captured: CapturedRequest | undefined;
    const stdout = createOutput();
    const fetch = stubFetch(async (input, init) => {
      captured = { url: new URL(String(input)), init };
      return jsonResponse({ object: "inbox_draft", id: "eml_draft" }, { status: 201 });
    });

    const code = await runCli(
      [
        "inbox",
        "compose-draft",
        "mbx_123",
        "--to",
        "Jane <jane@example.com>",
        "--to",
        "ops@example.com",
        "--bcc",
        "audit@example.com",
        "--subject",
        "Kickoff",
        "--text",
        "Draft for review.",
        "--idempotency-key",
        "draft-123",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch,
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/inbox/drafts");
    expect(captured?.init?.method).toBe("POST");
    expect(headersFrom(captured?.init).get("idempotency-key")).toBe("draft-123");
    expect(await readJsonBody(captured?.init)).toEqual({
      to: ["Jane <jane@example.com>", "ops@example.com"],
      bcc: ["audit@example.com"],
      subject: "Kickoff",
      text: "Draft for review.",
    });
    expect(JSON.parse(stdout.text()).object).toBe("inbox_draft");
  });

  test("passes the inbox listing filters", async () => {
    const urls: URL[] = [];
    const fetch = stubFetch(async (input) => {
      const url = new URL(String(input));
      urls.push(url);
      const object = url.pathname.endsWith("/threads") ? "inbox_threads" : "inbox_messages";
      return jsonResponse({ object, data: [], search_index_incomplete: true, pagination: {} });
    });
    const output = createOutput();
    const options = {
      stdout: output.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch,
    };
    const textFilters = ["--from", "jane@example.com", "--to", "billing", "--subject", "Invoice"];

    expect(
      await runCli(["inbox", "list", "mbx_123", ...textFilters, "--has-attachment"], options),
    ).toBe(0);
    expect(await runCli(["inbox", "list", "mbx_123", "--has-attachment", "false"], options)).toBe(
      0,
    );
    expect(await runCli(["inbox", "list", "mbx_123", "--unread"], options)).toBe(0);
    expect(await runCli(["inbox", "list", "mbx_123", "--unread", "false"], options)).toBe(0);
    expect(await runCli(["inbox", "threads", "mbx_123", "--unread"], options)).toBe(0);

    expect(output.text()).toContain('"search_index_incomplete": true');
    expect(Object.fromEntries(urls[0]?.searchParams ?? [])).toEqual({
      from: "jane@example.com",
      to: "billing",
      subject: "Invoice",
      has_attachment: "true",
    });
    expect(Object.fromEntries(urls[1]?.searchParams ?? [])).toEqual({ has_attachment: "false" });
    expect(Object.fromEntries(urls[2]?.searchParams ?? [])).toEqual({ unread: "true" });
    expect(Object.fromEntries(urls[3]?.searchParams ?? [])).toEqual({ unread: "false" });
    expect(urls[4]?.pathname).toBe("/v1/mailboxes/mbx_123/inbox/threads");
    expect(Object.fromEntries(urls[4]?.searchParams ?? [])).toEqual({ unread: "true" });
  });

  test("updates mailbox hold and releases an exact security snapshot", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      const request = { url: new URL(String(input)), init };
      requests.push(request);
      if (request.url.pathname.endsWith("/security-review")) {
        return jsonResponse({
          object: "inbox_message_security_review",
          mailbox_id: "mbx_123",
          message_id: "eml_123",
          security: { status: "flagged", review: { decision: "released" } },
        });
      }
      return jsonResponse({ object: "mailbox", id: "mbx_123", agent_security_hold: true });
    });
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch,
    };

    expect(
      await runCli(["mailboxes", "update", "mbx_123", "--agent-security-hold", "true"], options),
    ).toBe(0);
    expect(
      await runCli(
        [
          "inbox",
          "security-review",
          "mbx_123",
          "eml_123",
          "--reason",
          "Known invoice workflow",
          "--expected-content-sha256",
          "a".repeat(64),
        ],
        options,
      ),
    ).toBe(0);

    expect(requests.map((request) => `${request.init?.method} ${request.url.pathname}`)).toEqual([
      "PATCH /v1/mailboxes/mbx_123",
      "POST /v1/mailboxes/mbx_123/inbox/messages/eml_123/security-review",
    ]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({ agent_security_hold: true });
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      decision: "release",
      reason: "Known invoice workflow",
      expected_content_sha256: "a".repeat(64),
    });
  });

  test("corrects a saved draft with only the fields it names", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const fetch = stubFetch(async (input, init) => {
      captured = { url: new URL(String(input)), init };
      return jsonResponse({ object: "inbox_draft", id: "eml_1", message_id: "eml_2" });
    });

    const code = await runCli(
      [
        "inbox",
        "update-compose-draft",
        "mbx_123",
        "eml_1",
        "--subject",
        "Kickoff",
        "--text",
        "Fixed",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch,
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/inbox/drafts/eml_1");
    expect(captured?.init?.method).toBe("PATCH");
    expect(await readJsonBody(captured?.init)).toEqual({ subject: "Kickoff", text: "Fixed" });
  });

  test("prints a stored message as raw MIME", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(["inbox", "raw", "mbx_123", "eml_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return new Response("Subject: Hi\r\n\r\nHello", {
          headers: { "Content-Type": "message/rfc822" },
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/inbox/messages/eml_1/raw");
    expect(stdout.text()).toBe("Subject: Hi\r\n\r\nHello");
  });

  test("reads, deletes and replaces the files of saved drafts", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse({ object: "inbox_draft", id: "eml_1" });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const out = createOutput().out;

    expect(
      await runCli(["inbox", "get-compose-draft", "mbx_123", "eml_1"], { stdout: out, env, fetch }),
    ).toBe(0);
    expect(
      await runCli(
        [
          "inbox",
          "update-compose-draft",
          "mbx_123",
          "eml_1",
          "--keep-attachment",
          "blob_1",
          "--staged-attachment-id",
          "sat_2",
        ],
        { stdout: out, env, fetch },
      ),
    ).toBe(0);
    expect(
      await runCli(["inbox", "update-draft", "mbx_123", "thr_1", "drf_1", "--clear-attachments"], {
        stdout: out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(
      await runCli(["inbox", "delete-compose-draft", "mbx_123", "eml_1"], {
        stdout: out,
        env,
        fetch,
      }),
    ).toBe(0);

    expect(
      requests.map((request) => `${request.init?.method ?? "GET"} ${request.url.pathname}`),
    ).toEqual([
      "GET /v1/mailboxes/mbx_123/inbox/drafts/eml_1",
      "PATCH /v1/mailboxes/mbx_123/inbox/drafts/eml_1",
      "PATCH /v1/mailboxes/mbx_123/inbox/threads/thr_1/drafts/drf_1",
      "DELETE /v1/mailboxes/mbx_123/inbox/drafts/eml_1",
    ]);
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      attachments: [{ id: "blob_1" }, { staged_attachment_id: "sat_2" }],
    });
    expect(await readJsonBody(requests[2]?.init)).toEqual({ attachments: [] });
  });

  test("rejects a draft correction that changes nothing", async () => {
    const stderr = createOutput();
    const code = await runCli(["inbox", "update-compose-draft", "mbx_123", "eml_1"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });
    expect(code).toBe(1);
  });

  test.each([
    { label: "an empty --to", to: ["--to", ""] },
    { label: "a bare --to", to: ["--to"] },
    { label: "no --to", to: [] },
  ])("refuses a reply with $label", async ({ to }) => {
    const stderr = createOutput();
    let requested = false;
    const code = await runCli(["messages", "reply", "msg_123", ...to, "--text", "Thanks"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
      fetch: stubFetch(async () => {
        requested = true;
        return jsonResponse({});
      }),
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide at least one --to recipient.");
    expect(requested).toBe(false);
  });

  test("rejects an inbox compose-draft without a body", async () => {
    const stderr = createOutput();

    const code = await runCli(["inbox", "compose-draft", "mbx_123", "--to", "jane@example.com"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide --text or --html.");
  });

  describe("--attach", () => {
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
    const sendArgs = ["messages", "send", "--to", "ada@example.com", "--subject", "Hi"];

    function withFiles(run: (dir: string) => Promise<void>): () => Promise<void> {
      return async () => {
        const dir = mkdtempSync(join(tmpdir(), "shipmail-attach-"));
        try {
          await run(dir);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      };
    }

    function recordingFetch(requests: CapturedRequest[]): typeof fetch {
      let staged = 0;
      return stubFetch(async (input, init) => {
        const url = new URL(String(input));
        requests.push({ url, init });
        if (url.pathname.endsWith("/staged-attachments")) {
          staged += 1;
          return jsonResponse(
            { object: "staged_attachment", id: `sat_${staged}` },
            { status: 201 },
          );
        }
        if (url.pathname.startsWith("/v1/scheduled-messages/") && init?.method !== "PATCH") {
          return jsonResponse({ object: "scheduled_message", id: "msg_1", mailbox_id: "mbx_9" });
        }
        return jsonResponse({ object: "message", id: "msg_1" });
      });
    }

    test(
      "sends small files inline with the name and type from the path",
      withFiles(async (dir) => {
        const pdf = join(dir, "invoice, march.pdf");
        const other = join(dir, "notes");
        writeFileSync(pdf, "pdf");
        writeFileSync(other, "x");
        const requests: CapturedRequest[] = [];
        const code = await runCli(
          [
            ...sendArgs,
            "--from",
            "hello@example.com",
            "--text",
            "Hi",
            "--attach",
            pdf,
            "--attach",
            other,
          ],
          { stdout: createOutput().out, env, fetch: recordingFetch(requests) },
        );
        expect(code).toBe(0);
        expect(requests.map((request) => request.url.pathname)).toEqual(["/v1/messages"]);
        expect(await readJsonBody(requests[0]?.init)).toMatchObject({
          attachments: [
            { filename: "invoice, march.pdf", content: "cGRm", content_type: "application/pdf" },
            { filename: "notes", content: "eA==", content_type: "application/octet-stream" },
          ],
        });
      }),
    );

    test(
      "stages files over the inline limit through the sending mailbox",
      withFiles(async (dir) => {
        const big = join(dir, "video.mp4");
        writeFileSync(big, new Uint8Array(7 * 1024 * 1024 + 1));
        const requests: CapturedRequest[] = [];
        const code = await runCli(
          [...sendArgs, "--mailbox-id", "mbx_1", "--text", "Hi", "--attach", big],
          { stdout: createOutput().out, env, fetch: recordingFetch(requests) },
        );
        expect(code).toBe(0);
        expect(requests.map((request) => request.url.pathname)).toEqual([
          "/v1/mailboxes/mbx_1/staged-attachments",
          "/v1/messages",
        ]);
        expect(requests[0]?.url.searchParams.get("filename")).toBe("video.mp4");
        expect(headersFrom(requests[0]?.init).get("content-type")).toBe("video/mp4");
        const body = await readJsonBody(requests[1]?.init);
        expect(body).toMatchObject({ staged_attachment_ids: ["sat_1"] });
        expect(body).not.toHaveProperty("attachments");
      }),
    );

    test(
      "refuses to stage for a --from send without a mailbox",
      withFiles(async (dir) => {
        const big = join(dir, "video.mp4");
        writeFileSync(big, new Uint8Array(7 * 1024 * 1024 + 1));
        const requests: CapturedRequest[] = [];
        const stderr = createOutput();
        const code = await runCli(
          [...sendArgs, "--from", "app@example.com", "--text", "Hi", "--attach", big],
          { stderr: stderr.out, env, fetch: recordingFetch(requests) },
        );
        expect(code).toBe(1);
        expect(requests).toEqual([]);
        expect(stderr.text()).toContain("A transactional sender takes inline files only");
      }),
    );

    test(
      "stages files for drafts and scheduled updates",
      withFiles(async (dir) => {
        const file = join(dir, "photo.PNG");
        writeFileSync(file, "png");
        const requests: CapturedRequest[] = [];
        const fetch = recordingFetch(requests);
        const out = createOutput().out;
        expect(
          await runCli(
            [
              "inbox",
              "compose-draft",
              "mbx_1",
              "--to",
              "ada@example.com",
              "--text",
              "Hi",
              "--attach",
              file,
            ],
            { stdout: out, env, fetch },
          ),
        ).toBe(0);
        expect(
          await runCli(
            [
              "inbox",
              "update-draft",
              "mbx_1",
              "thr_1",
              "drf_1",
              "--keep-attachment",
              "blob_1",
              "--attach",
              file,
            ],
            { stdout: out, env, fetch },
          ),
        ).toBe(0);
        expect(
          await runCli(
            [
              "scheduled-messages",
              "update",
              "msg_1",
              "--to",
              "ada@example.com",
              "--subject",
              "Hi",
              "--text",
              "Hi",
              "--scheduled-at",
              "2026-12-01T08:00:00.000Z",
              "--attach",
              file,
            ],
            { stdout: out, env, fetch },
          ),
        ).toBe(0);
        expect(
          requests.map((request) => `${request.init?.method ?? "GET"} ${request.url.pathname}`),
        ).toEqual([
          "POST /v1/mailboxes/mbx_1/staged-attachments",
          "POST /v1/mailboxes/mbx_1/inbox/drafts",
          "POST /v1/mailboxes/mbx_1/staged-attachments",
          "PATCH /v1/mailboxes/mbx_1/inbox/threads/thr_1/drafts/drf_1",
          "GET /v1/scheduled-messages/msg_1",
          "POST /v1/mailboxes/mbx_9/staged-attachments",
          "PATCH /v1/scheduled-messages/msg_1",
        ]);
        expect(headersFrom(requests[0]?.init).get("content-type")).toBe("image/png");
        expect(await readJsonBody(requests[1]?.init)).toMatchObject({
          staged_attachment_ids: ["sat_1"],
        });
        expect(await readJsonBody(requests[3]?.init)).toEqual({
          attachments: [{ id: "blob_1" }, { staged_attachment_id: "sat_2" }],
        });
        expect(await readJsonBody(requests[6]?.init)).toMatchObject({
          staged_attachment_ids: ["sat_3"],
        });
      }),
    );

    test("refuses --attach with --clear-attachments before uploading", async () => {
      const requests: CapturedRequest[] = [];
      const code = await runCli(
        [
          "inbox",
          "update-draft",
          "mbx_1",
          "thr_1",
          "drf_1",
          "--clear-attachments",
          "--attach",
          "/dev/null",
        ],
        { stderr: createOutput().out, env, fetch: recordingFetch(requests) },
      );
      expect(code).toBe(1);
      expect(requests).toEqual([]);
    });
  });

  test("injects a fake inbound sandbox message", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "mailboxes",
        "sandbox-inbound",
        "mbx_123",
        "--from",
        "customer@example.com",
        "--subject",
        "Sandbox reply",
        "--text",
        "Looks good",
        "--message-id",
        "<reply-1@example.com>",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test_key", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "message", id: "msg_test", mode: "test" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/mailboxes/mbx_123/sandbox/inbound");
    expect(await readJsonBody(captured?.init)).toEqual({
      from: "customer@example.com",
      subject: "Sandbox reply",
      text: "Looks good",
      message_id: "<reply-1@example.com>",
    });
    expect(JSON.parse(stdout.text()).mode).toBe("test");
  });

  test("lists newsletter domains through the SDK resource", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["newsletter-domains", "list", "--limit", "10"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          data: [{ object: "newsletter_domain", id: "nwsdom_123" }],
          pagination: { next_cursor: null, has_more: false, limit: 10 },
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://api.shipmail.to/v1/newsletter-domains?limit=10");
    expect(captured?.init?.method).toBe("GET");
    expect(headersFrom(captured?.init).get("authorization")).toBe("Bearer sm_test");
    expect(JSON.parse(stdout.text()).data[0].id).toBe("nwsdom_123");
  });

  test("lists newsletter sender identities through the SDK resource", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["newsletter-sender-identities", "list", "--limit", "10"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          data: [{ object: "newsletter_sender_identity", id: "nwsid_123" }],
          pagination: { next_cursor: null, has_more: false, limit: 10 },
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.href).toBe(
      "https://api.shipmail.to/v1/newsletter-sender-identities?limit=10",
    );
    expect(captured?.init?.method).toBe("GET");
    expect(headersFrom(captured?.init).get("authorization")).toBe("Bearer sm_test");
    expect(JSON.parse(stdout.text()).data[0].id).toBe("nwsid_123");
  });

  test("gets one newsletter domain and one sender identity", async () => {
    const paths: string[] = [];
    const fetch = stubFetch(async (input) => {
      paths.push(new URL(String(input)).pathname);
      return jsonResponse({ id: "x" });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    expect(
      await runCli(["newsletter-domains", "get", "nwsdom_1"], {
        stdout: createOutput().out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(
      await runCli(["newsletter-sender-identities", "get", "nwsid_1"], {
        stdout: createOutput().out,
        env,
        fetch,
      }),
    ).toBe(0);
    expect(paths).toEqual([
      "/v1/newsletter-domains/nwsdom_1",
      "/v1/newsletter-sender-identities/nwsid_1",
    ]);
  });

  test("previews a newsletter for one subscriber", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(["newsletters", "preview", "nws_1", "--subscriber-id", "audmem_1"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "newsletter_preview", subject: "Hi" });
      }),
    });
    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_1/preview");
    expect(await readJsonBody(captured?.init)).toEqual({
      preview_as: { type: "subscriber", subscriber_id: "audmem_1" },
    });
  });

  test("lists a newsletter's recipients and finds one by email", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    const listed = await runCli(
      [
        "newsletters",
        "recipients",
        "list",
        "nws_1",
        "--status",
        "skipped",
        "--reason",
        "opted_out",
        "--limit",
        "10",
      ],
      { stdout: createOutput().out, env, fetch },
    );
    const found = await runCli(
      ["newsletters", "recipients", "by-email", "nws_1", "reader@example.com"],
      { stdout: createOutput().out, env, fetch },
    );

    expect(listed).toBe(0);
    expect(found).toBe(0);
    expect(requests[0]?.url.href).toBe(
      "https://api.shipmail.to/v1/newsletters/nws_1/recipients?limit=10&status=skipped&reason=opted_out",
    );
    expect(requests[1]?.url.pathname).toBe(
      "/v1/newsletters/nws_1/recipients/by-email/reader%40example.com",
    );

    const stderr = createOutput();
    const invalid = await runCli(
      ["newsletters", "recipients", "list", "nws_1", "--status", "opened"],
      { stderr: stderr.out, env, fetch },
    );
    expect(invalid).not.toBe(0);
    expect(stderr.text()).toContain("--status must be one of: pending,");
  });

  test("sets up, verifies and deletes a newsletter domain", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : jsonResponse({ object: "newsletter_domain", id: "nwsdom_1", dns_records: [] });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    const create = await runCli(
      [
        "newsletter-domains",
        "create",
        "--root-domain",
        "example.com",
        "--reply-to-address",
        "hello@example.com",
        "--subdomain",
        "news",
      ],
      { stdout: createOutput().out, env, fetch },
    );
    const verify = await runCli(["newsletter-domains", "verify", "nwsdom_1"], {
      stdout: createOutput().out,
      env,
      fetch,
    });
    const remove = await runCli(["newsletter-domains", "delete", "nwsdom_1"], {
      stdout: createOutput().out,
      env,
      fetch,
    });

    expect([create, verify, remove]).toEqual([0, 0, 0]);
    expect(requests.map((r) => [r.init?.method, r.url.pathname])).toEqual([
      ["POST", "/v1/newsletter-domains"],
      ["POST", "/v1/newsletter-domains/nwsdom_1/verify"],
      ["DELETE", "/v1/newsletter-domains/nwsdom_1"],
    ]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      root_domain: "example.com",
      reply_to_address: "hello@example.com",
      subdomain: "news",
    });
  });

  test("sets up a newsletter domain on the hosted main domain", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return jsonResponse({ object: "newsletter_domain", id: "nwsdom_1", mail_from_domain: null });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    const code = await runCli(
      [
        "newsletter-domains",
        "create",
        "--root-domain",
        "example.com",
        "--reply-to-address",
        "hello@example.com",
        "--main-domain",
      ],
      { stdout: createOutput().out, env, fetch },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      root_domain: "example.com",
      reply_to_address: "hello@example.com",
      subdomain: null,
    });
  });

  test("creates, updates and deletes a newsletter sender identity", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      return init?.method === "DELETE"
        ? new Response(null, { status: 204 })
        : jsonResponse({ object: "newsletter_sender_identity", id: "nwsid_1" });
    });
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    const create = await runCli(
      [
        "newsletter-sender-identities",
        "create",
        "--newsletter-domain-id",
        "nwsdom_1",
        "--from-name",
        "Acme",
        "--business-name",
        "Acme Ltd.",
      ],
      { stdout: createOutput().out, env, fetch },
    );
    const update = await runCli(
      ["newsletter-sender-identities", "update", "nwsid_1", "--make-default", "true"],
      { stdout: createOutput().out, env, fetch },
    );
    const remove = await runCli(["newsletter-sender-identities", "delete", "nwsid_1"], {
      stdout: createOutput().out,
      env,
      fetch,
    });

    expect([create, update, remove]).toEqual([0, 0, 0]);
    expect(requests.map((r) => [r.init?.method, r.url.pathname])).toEqual([
      ["POST", "/v1/newsletter-sender-identities"],
      ["PATCH", "/v1/newsletter-sender-identities/nwsid_1"],
      ["DELETE", "/v1/newsletter-sender-identities/nwsid_1"],
    ]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      newsletter_domain_id: "nwsdom_1",
      from_name: "Acme",
      business_name: "Acme Ltd.",
    });
    expect(await readJsonBody(requests[1]?.init)).toEqual({ make_default: true });
  });

  test("registers newsletter assets from existing CDN URLs", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "newsletter-assets",
        "register-url",
        "https://cdn.shipmail.to/newsletter-images/org_123/hero.png",
        "--filename",
        "hero.png",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "newsletter_asset", id: "nwsasset_123" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletter-assets");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      url: "https://cdn.shipmail.to/newsletter-images/org_123/hero.png",
      filename: "hero.png",
    });
    expect(JSON.parse(stdout.text()).id).toBe("nwsasset_123");
  });

  test("lists newsletter assets with filtering and cursor pagination", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "newsletter-assets",
        "list",
        "--kind",
        "image",
        "--q",
        "hero",
        "--limit",
        "25",
        "--cursor",
        "next-page",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            data: [],
            pagination: { next_cursor: null, has_more: false, limit: 25 },
            storage: {
              used_bytes: 1_024,
              limit_bytes: null,
              remaining_bytes: null,
              over_limit: false,
              plan: "free",
              is_in_trial: false,
              next_upgrade: null,
            },
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletter-assets");
    expect(captured?.url.searchParams.get("kind")).toBe("image");
    expect(captured?.url.searchParams.get("q")).toBe("hero");
    expect(captured?.url.searchParams.get("limit")).toBe("25");
    expect(captured?.url.searchParams.get("cursor")).toBe("next-page");
    expect(JSON.parse(stdout.text()).storage.limit_bytes).toBeNull();
  });

  test("uploads newsletter images through direct storage and single-use completion", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-newsletter-upload-"));
    try {
      const file = join(dir, "hero.png");
      writeFileSync(file, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
      const requests: CapturedRequest[] = [];
      const stdout = createOutput();
      const code = await runCli(["newsletter-assets", "upload", file], {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          const request = { url: new URL(String(input)), init };
          requests.push(request);
          if (request.url.pathname === "/v1/newsletter-assets/upload-tokens") {
            return jsonResponse(
              {
                object: "newsletter_asset_upload",
                kind: "image",
                filename: "hero.png",
                content_type: "image/png",
                size: 4,
                sha256: "a".repeat(64),
                upload_url: "https://r2.example/hero.png?signed=put",
                upload_method: "PUT",
                upload_headers: {
                  "Content-Type": "image/png",
                  "If-None-Match": "*",
                },
                complete_url: "https://api.shipmail.to/v1/newsletter-asset-uploads/token",
                complete_method: "POST",
                expires_at: "2026-08-09T12:05:00.000Z",
              },
              { status: 201 },
            );
          }
          if (request.url.hostname === "r2.example") return new Response(null, { status: 200 });
          return jsonResponse({ object: "newsletter_asset", id: "nwsasset_123" }, { status: 201 });
        }),
      });

      expect(code).toBe(0);
      expect(requests.map((request) => request.init?.method)).toEqual(["POST", "PUT", "POST"]);
      expect(headersFrom(requests[0]?.init).get("authorization")).toBe("Bearer sm_test");
      expect(headersFrom(requests[1]?.init).get("authorization")).toBeNull();
      expect(headersFrom(requests[1]?.init).get("if-none-match")).toBe("*");
      expect(headersFrom(requests[2]?.init).get("authorization")).toBeNull();
      expect(JSON.parse(stdout.text()).id).toBe("nwsasset_123");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("creates newsletters from flags and blocks JSON", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "newsletters",
        "create",
        "--audience-id",
        "aud_123",
        "--sender-identity-id",
        "nwsid_456",
        "--name",
        "July changelog",
        "--subject",
        "What shipped in July",
        "--blocks",
        '[{"type":"heading","level":1,"text":"July updates"},{"type":"paragraph","body":"Read the <a href=\\"https://example.com/launch\\">launch notes</a>."},{"type":"link_card","url":"https://example.com/launch"},{"type":"event","event_id":"nwsevt_abcdefghijklmnopqrstuvwx"},{"type":"poll","question":"Next topic?","answers":["API","Email"],"allow_comments":false}]',
        "--send-window-hours",
        "6",
        "--feed-entry-url",
        "https://example.com/",
        "--styling-mode",
        "plain",
        "--track-engagement",
        "true",
        "--add-utm-tags",
        "true",
        "--view-in-browser",
        "false",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(
            { object: "newsletter", id: "nws_123", status: "draft" },
            { status: 201 },
          );
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      audience_id: "aud_123",
      sender_identity_id: "nwsid_456",
      name: "July changelog",
      subject: "What shipped in July",
      blocks: [
        { type: "heading", level: 1, text: "July updates" },
        {
          type: "paragraph",
          body: 'Read the <a href="https://example.com/launch">launch notes</a>.',
        },
        { type: "link_card", url: "https://example.com/launch" },
        { type: "event", event_id: "nwsevt_abcdefghijklmnopqrstuvwx" },
        { type: "poll", question: "Next topic?", answers: ["API", "Email"], allow_comments: false },
      ],
      send_window_hours: 6,
      feed_entry_url: "https://example.com/",
      styling_mode: "plain",
      track_engagement: true,
      add_utm_tags: true,
      view_in_browser: false,
    });
    expect(JSON.parse(stdout.text()).id).toBe("nws_123");
  });

  test("creates newsletters with plain-text body", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "newsletters",
        "create",
        "--audience-id",
        "aud_123",
        "--sender-identity-id",
        "nwsid_456",
        "--name",
        "Quick note",
        "--subject",
        "Hello",
        "--body-text",
        "Plain text draft.",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse(
            { object: "newsletter", id: "nws_124", status: "draft" },
            { status: 201 },
          );
        }),
      },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({
      audience_id: "aud_123",
      sender_identity_id: "nwsid_456",
      name: "Quick note",
      subject: "Hello",
      body_text: "Plain text draft.",
    });
  });

  test("rejects newsletter create without a body", async () => {
    const stderr = createOutput();

    const code = await runCli(
      [
        "newsletters",
        "create",
        "--audience-id",
        "aud_123",
        "--sender-identity-id",
        "nwsid_456",
        "--name",
        "Empty",
        "--subject",
        "No body",
      ],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain(
      "Provide at least one of --blocks, --body-html, --body-text, or --markdown.",
    );
  });

  test("duplicates a newsletter draft through POST", async () => {
    const stdout = createOutput();
    const code = await runCli(["newsletters", "duplicate", "nws_789"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        expect(new URL(String(input)).pathname).toBe("/v1/newsletters/nws_789/duplicate");
        expect(init?.method).toBe("POST");
        return jsonResponse({ object: "newsletter", id: "nws_copy", status: "draft" });
      }),
    });
    expect(code).toBe(0);
    expect(stdout.text()).toContain("nws_copy");
  });

  test("forwards product, gallery, table and table_of_contents blocks through --blocks", async () => {
    const image = { image_url: "https://example.com/cup.jpg", alt: "Blue cup" };
    const blocks = [
      { type: "table_of_contents", title: null, depth: 3, numbered: false, linked: true },
      {
        type: "table",
        headers: ["Item", "Price"],
        rows: [
          ["Cup", "$12"],
          ["Plate", ""],
        ],
        caption: "Prices",
        align: ["left", "right"],
        row_headers: true,
        mobile: "grid",
        visibility: { channel: "email" },
      },
      { type: "product", ...image, name: "Cup", label: "Shop", url: "https://example.com/cup" },
      {
        type: "gallery",
        images: [image, { image_url: "https://example.com/plate.jpg", alt: "Plate" }],
        columns: 2,
        mobile_columns: 1,
      },
    ];
    let body: unknown;
    const code = await runCli(
      ["newsletters", "update", "nws_789", "--blocks", JSON.stringify(blocks)],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (_input, init) => {
          body = await readJsonBody(init);
          return jsonResponse({ object: "newsletter", id: "nws_789", status: "draft" });
        }),
      },
    );
    expect(code).toBe(0);
    expect(body).toEqual({ blocks });
  });

  test("updates newsletters through PATCH", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "newsletters",
        "update",
        "nws_789",
        "--subject",
        "Updated subject",
        "--feed-entry-url",
        "https://example.com/linked-post",
        "--styling-mode",
        "styled",
        "--track-engagement",
        "false",
        "--add-utm-tags",
        "false",
        "--view-in-browser",
        "true",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "newsletter", id: "nws_789", subject: "Updated subject" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_789");
    expect(captured?.init?.method).toBe("PATCH");
    expect(await readJsonBody(captured?.init)).toEqual({
      subject: "Updated subject",
      feed_entry_url: "https://example.com/linked-post",
      styling_mode: "styled",
      track_engagement: false,
      add_utm_tags: false,
      view_in_browser: true,
    });
  });

  test("rejects invalid newsletter styling mode", async () => {
    const stderr = createOutput();

    const code = await runCli(["newsletters", "update", "nws_789", "--styling-mode", "minimal"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--styling-mode must be styled or plain.");
  });

  test("sends the newsletter publish target on update", async () => {
    let captured: { url: URL; init: RequestInit | undefined } | undefined;

    const code = await runCli(["newsletters", "update", "nws_789", "--publish-target", "website"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "newsletter", id: "nws_789", status: "draft" });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_789");
    expect(await readJsonBody(captured?.init)).toEqual({ publish_target: "website" });
  });

  test("rejects an invalid newsletter publish target", async () => {
    const stderr = createOutput();

    const code = await runCli(["newsletters", "update", "nws_789", "--publish-target", "rss"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain(
      "--publish-target must be email_and_website, email or website.",
    );
  });

  test("rejects invalid newsletter track engagement", async () => {
    const stderr = createOutput();

    const code = await runCli(["newsletters", "update", "nws_789", "--track-engagement", "maybe"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--track-engagement must be true or false.");
  });

  test("rejects invalid newsletter UTM tags", async () => {
    const stderr = createOutput();

    const code = await runCli(["newsletters", "update", "nws_789", "--add-utm-tags", "maybe"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--add-utm-tags must be true or false.");
  });

  test("runs newsletter preflight", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["newsletters", "preflight", "nws_789"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "newsletter_preflight", newsletter_id: "nws_789" });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_789/preflight");
    expect(captured?.init?.method).toBe("POST");
    expect(JSON.parse(stdout.text()).newsletter_id).toBe("nws_789");
  });

  test("sends newsletter tests", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["newsletters", "test-send", "nws_789", "--recipient-email", "owner@example.com"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "newsletter_test_send", id: "nwstest_123" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_789/test-send");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({ recipient_email: "owner@example.com" });
  });

  test("schedules newsletters", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["newsletters", "schedule", "nws_789", "--scheduled-at", "2026-08-01T09:00:00.000Z"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "newsletter", id: "nws_789", status: "scheduled" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/v1/newsletters/nws_789/schedule");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      scheduled_at: "2026-08-01T09:00:00.000Z",
    });
  });

  test("schedules to the most engaged readers and sends to more", async () => {
    const requests: CapturedRequest[] = [];
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          requests.push({ url: new URL(String(input)), init });
          return jsonResponse({ object: "newsletter", id: "nws_789", status: "sending" });
        }),
      });

    expect(
      await run([
        "newsletters",
        "schedule",
        "nws_789",
        "--scheduled-at",
        "2026-08-01T09:00:00.000Z",
        "--limit",
        "500",
      ]),
    ).toBe(0);
    expect(await run(["newsletters", "send-more", "nws_789", "--count", "1000"])).toBe(0);
    expect(await run(["newsletters", "send-more", "nws_789"])).toBe(0);
    expect(requests.map((request) => request.url.pathname)).toEqual([
      "/v1/newsletters/nws_789/schedule",
      "/v1/newsletters/nws_789/send-more",
      "/v1/newsletters/nws_789/send-more",
    ]);
    expect(await Promise.all(requests.map((request) => readJsonBody(request.init)))).toEqual([
      { scheduled_at: "2026-08-01T09:00:00.000Z", limit: 500 },
      { count: 1000 },
      {},
    ]);
  });

  test("sets a subject test and audience list cleanup", async () => {
    const requests: CapturedRequest[] = [];
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          requests.push({ url: new URL(String(input)), init });
          return jsonResponse({ object: "newsletter", id: "nws_789" });
        }),
      });

    expect(
      await run([
        "newsletters",
        "update",
        "nws_789",
        "--subject-b",
        "Another subject",
        "--subject-test-percent",
        "15",
      ]),
    ).toBe(0);
    expect(await run(["newsletters", "update", "nws_789", "--clear-subject-b"])).toBe(0);
    expect(
      await run([
        "audiences",
        "update",
        "aud_1",
        "--cleanup",
        "true",
        "--cleanup-inactive-days",
        "90",
        "--view-in-browser-default",
        "false",
        "--track-engagement-default",
        "true",
        "--cleanup-send-last-chance",
        "false",
      ]),
    ).toBe(0);
    expect(
      await run([
        "audiences",
        "update",
        "aud_1",
        "--publish-target-default",
        "website",
        "--add-utm-tags-default",
        "true",
        "--feed-entry-url-default",
        "https://example.com/blog",
      ]),
    ).toBe(0);
    expect(await run(["audiences", "update", "aud_1", "--feed-entry-url-default", "null"])).toBe(0);
    expect(await Promise.all(requests.map((request) => readJsonBody(request.init)))).toEqual([
      { subject_b: "Another subject", subject_test_percent: 15 },
      { subject_b: null },
      {
        view_in_browser_default: false,
        track_engagement_default: true,
        cleanup_enabled: true,
        cleanup_inactive_days: 90,
        cleanup_send_last_chance: false,
      },
      {
        publish_target_default: "website",
        add_utm_tags_default: true,
        feed_entry_url_default: "https://example.com/blog",
      },
      { feed_entry_url_default: null },
    ]);
  });

  test("sets and clears a newsletter's topics", async () => {
    const requests: CapturedRequest[] = [];
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          requests.push({ url: new URL(String(input)), init });
          return jsonResponse({ object: "newsletter", id: "nws_789" });
        }),
      });

    expect(
      await run(["newsletters", "update", "nws_789", "--topics", "Databases, Observability"]),
    ).toBe(0);
    expect(await run(["newsletters", "update", "nws_789", "--clear-topics"])).toBe(0);
    expect(await run(["newsletters", "update", "nws_789", "--topics", ""])).not.toBe(0);
    expect(await run(["newsletters", "update", "nws_789", "--topics"])).not.toBe(0);
    expect(await Promise.all(requests.map((request) => readJsonBody(request.init)))).toEqual([
      { topics: ["Databases", "Observability"] },
      { topics: [] },
    ]);
  });

  test("sets and clears an audience's email wording", async () => {
    const requests: CapturedRequest[] = [];
    const stderr = createOutput();
    const run = (args: readonly string[]) =>
      runCli([...args], {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          requests.push({ url: new URL(String(input)), init });
          return jsonResponse({ object: "audience", id: "aud_1" });
        }),
      });
    const copy = {
      fr: { subject: "Confirmez votre inscription", message: "Un clic et c'est fait." },
    };

    expect(
      await run([
        "audiences",
        "update",
        "aud_1",
        "--confirmation-email-copy",
        JSON.stringify(copy),
        "--last-chance-email-copy",
        "null",
      ]),
    ).toBe(0);
    expect(
      await run(["audiences", "update", "aud_1", "--confirmation-email-copy", '{"de":{}}']),
    ).toBe(1);
    expect(requests.map((request) => request.url.pathname)).toEqual(["/v1/audiences/aud_1"]);
    expect(await readJsonBody(requests[0]?.init)).toEqual({
      confirmation_email_copy: copy,
      last_chance_email_copy: null,
    });
    expect(stderr.text()).toContain("--confirmation-email-copy must be null or a JSON object");
  });

  test("cancels and resumes newsletters", async () => {
    const stdout = createOutput();
    const paths: string[] = [];

    const firstCode = await runCli(["newsletters", "cancel", "nws_789"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input) => {
        paths.push(new URL(String(input)).pathname);
        return jsonResponse({ object: "newsletter", id: "nws_789", status: "cancelled" });
      }),
    });
    const secondCode = await runCli(["newsletters", "resume", "nws_789"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
      fetch: stubFetch(async (input) => {
        paths.push(new URL(String(input)).pathname);
        return jsonResponse({ object: "newsletter", id: "nws_789", status: "sending" });
      }),
    });

    expect(firstCode).toBe(0);
    expect(secondCode).toBe(0);
    expect(paths).toEqual(["/v1/newsletters/nws_789/cancel", "/v1/newsletters/nws_789/resume"]);
  });

  test("rejects newsletter update without fields", async () => {
    const stderr = createOutput();

    const code = await runCli(["newsletters", "update", "nws_789"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide at least one field to update.");
  });

  test("builds send message requests from flags", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "messages",
        "send",
        "--mailbox-id",
        "mbx_123",
        "--to",
        "user@example.com",
        "--cc",
        "ops@example.com,dev@example.com",
        "--subject",
        "Hello",
        "--text",
        "It works.",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "message", id: "msg_123", status: "queued" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://api.shipmail.to/v1/messages");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      mailbox_id: "mbx_123",
      to: ["user@example.com"],
      cc: ["ops@example.com", "dev@example.com"],
      subject: "Hello",
      text: "It works.",
    });
    expect(JSON.parse(stdout.text())).toEqual({
      object: "message",
      id: "msg_123",
      status: "queued",
    });
  });

  test("creates a calendar event", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "calendar",
        "events",
        "create",
        "--mailbox",
        "hello@example.com",
        "--title",
        "Sync",
        "--start",
        "2026-08-01T14:00:00",
        "--timezone",
        "Europe/Paris",
        "--duration",
        "PT30M",
        "--invitation-language",
        "fr",
        "--operation-key",
        "calendar-create-0001",
        "--send-invitations",
        "false",
        "--reminders",
        '[{"minutes_before":15}]',
        "--attendees",
        '[{"email":"guest@example.com","name":"Guest"}]',
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "calendar_event", id: "evt_1" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/calendar/events");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      mailbox: "hello@example.com",
      operation_key: "calendar-create-0001",
      send_invitations: false,
      title: "Sync",
      start: "2026-08-01T14:00:00",
      timezone: "Europe/Paris",
      duration: "PT30M",
      invitation_language: "fr",
      reminders: [{ minutes_before: 15 }],
      attendees: [{ email: "guest@example.com", name: "Guest" }],
    });
    expect(JSON.parse(stdout.text()).id).toBe("evt_1");
  });

  test("lists calendar events with --search as q", async () => {
    let captured: URL | undefined;

    const code = await runCli(
      [
        "calendar",
        "events",
        "list",
        "--mailbox",
        "hello@example.com",
        "--from",
        "2026-08-01T00:00:00Z",
        "--to",
        "2026-08-08T00:00:00Z",
        "--calendar-id",
        "cal_1",
        "--search",
        "board review",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input) => {
          captured = new URL(String(input));
          return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.pathname).toBe("/api/v1/calendar/events");
    expect(captured?.searchParams.get("calendar_id")).toBe("cal_1");
    expect(captured?.searchParams.get("q")).toBe("board review");
  });

  test("gets, updates, and deletes calendar events with mailbox query", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      return jsonResponse({ object: "calendar_event", id: "evt_1" });
    });

    const getCode = await runCli(
      ["calendar", "events", "get", opaqueCalendarEventId, "--mailbox", "hello@example.com"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      },
    );
    const updateCode = await runCli(
      [
        "calendar",
        "events",
        "update",
        opaqueCalendarEventId,
        "--mailbox",
        "hello@example.com",
        "--location",
        "HQ",
        "--invitation-language",
        "es",
        "--operation-key",
        "calendar-update-0001",
        "--expected-revision",
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "--send-guest-updates",
        "false",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      },
    );
    const deleteStdout = createOutput();
    const deleteCode = await runCli(
      ["calendar", "events", "delete", opaqueCalendarEventId, "--mailbox", "hello@example.com"],
      {
        stdout: deleteStdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      },
    );

    expect(getCode).toBe(0);
    expect(updateCode).toBe(0);
    expect(deleteCode).toBe(0);
    expect(requests[0]?.url.pathname).toBe("/api/v1/calendar/events/evt%3Aopaque.123");
    expect(requests[0]?.url.searchParams.get("mailbox")).toBe("hello@example.com");
    expect(requests[1]?.init?.method).toBe("PATCH");
    expect(requests[1]?.url.pathname).toBe("/api/v1/calendar/events/evt%3Aopaque.123");
    expect(await readJsonBody(requests[1]?.init)).toEqual({
      mailbox: "hello@example.com",
      operation_key: "calendar-update-0001",
      expected_revision: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      send_guest_updates: false,
      invitation_language: "es",
      location: "HQ",
    });
    expect(requests[2]?.init?.method).toBe("DELETE");
    expect(requests[2]?.url.pathname).toBe("/api/v1/calendar/events/evt%3Aopaque.123");
    expect(requests[2]?.url.searchParams.get("mailbox")).toBe("hello@example.com");
    expect(JSON.parse(deleteStdout.text())).toEqual({ ok: true, id: opaqueCalendarEventId });
  });

  test("lists calendar events with mailbox/from/to query", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "calendar",
        "events",
        "list",
        "--mailbox",
        "hello@example.com",
        "--from",
        "2026-08-01T00:00:00Z",
        "--to",
        "2026-08-08T00:00:00Z",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/calendar/events");
    expect(captured?.url.searchParams.get("mailbox")).toBe("hello@example.com");
    expect(captured?.url.searchParams.get("from")).toBe("2026-08-01T00:00:00Z");
  });

  test("lists a mailbox's calendars", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["calendar", "calendars", "list", "--mailbox", "hello@example.com"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({
          data: [
            {
              object: "calendar",
              id: "xcal_0000000000000000000000aa",
              kind: "subscription",
              mailbox: "hello@example.com",
              name: "Family",
              color: null,
              is_default: false,
              read_only: true,
              blocks_time: true,
              shows_titles: false,
              status: "active",
              events_ready: true,
              last_synced_at: null,
              sync_failing: false,
            },
          ],
        });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/calendar/calendars");
    expect(captured?.url.searchParams.get("mailbox")).toBe("hello@example.com");
    expect(stdout.text()).toContain("xcal_0000000000000000000000aa");
  });

  test("reads availability and joins days into a comma list", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "calendar",
        "availability",
        "--mailbox",
        "hello@example.com",
        "--from",
        "2026-08-03T00:00:00Z",
        "--to",
        "2026-08-04T00:00:00Z",
        "--duration",
        "30",
        "--days",
        "1,3,5",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "calendar_availability",
            mailbox: "hello@example.com",
            from: "2026-08-03T00:00:00Z",
            to: "2026-08-04T00:00:00Z",
            duration_minutes: 30,
            timezone: "Etc/UTC",
            slots: [],
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/calendar/availability");
    expect(captured?.url.searchParams.get("days")).toBe("1,3,5");
    expect(captured?.url.searchParams.get("duration")).toBe("30");
  });

  test("creates a booking page", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "booking-pages",
        "create",
        "--name",
        "Intro",
        "--mailbox",
        "hello@example.com",
        "--slug",
        "intro",
        "--duration-minutes",
        "30",
        "--availability-days",
        "1,2,3,4,5",
        "--window-start-minutes",
        "540",
        "--window-end-minutes",
        "1020",
        "--timezone",
        "America/New_York",
        "--lock-timezone",
        "true",
        "--conferencing-provider",
        "google_meet",
        "--additional-attendees",
        "alex@example.com,sam@example.com",
        "--notify-host",
        "false",
        "--require-email-verification",
        "true",
        "--questions",
        '[{"label":"Company","type":"text","required":true}]',
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "booking_page", id: "bkp_1" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/booking-pages");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      name: "Intro",
      mailbox: "hello@example.com",
      slug: "intro",
      duration_minutes: 30,
      availability_days: [1, 2, 3, 4, 5],
      window_start_minutes: 540,
      window_end_minutes: 1020,
      timezone: "America/New_York",
      lock_timezone: true,
      conferencing_provider: "google_meet",
      additional_attendees: ["alex@example.com", "sam@example.com"],
      notify_host: false,
      require_email_verification: true,
      questions: [{ label: "Company", type: "text", required: true }],
    });
    expect(JSON.parse(stdout.text()).id).toBe("bkp_1");
  });

  test("creates a booking page from weekly hours with lengths, limits and emails", async () => {
    let captured: CapturedRequest | undefined;
    const weeklyHours = [
      { day: 1, start_minutes: 540, end_minutes: 720 },
      { day: 1, start_minutes: 780, end_minutes: 1020 },
    ];
    const overrides = [{ start_date: "2026-12-24", end_date: "2026-12-26", intervals: [] }];

    const code = await runCli(
      [
        "booking-pages",
        "create",
        "--name",
        "Consult",
        "--mailbox",
        "hello@example.com",
        "--slug",
        "consult",
        "--duration-minutes",
        "30",
        "--duration-options",
        "15,30,60",
        "--timezone",
        "Europe/Lisbon",
        "--weekly-hours",
        JSON.stringify(weeklyHours),
        "--date-overrides",
        JSON.stringify(overrides),
        "--max-bookings-per-day",
        "4",
        "--max-bookings-per-week",
        "12",
        "--reminder-minutes-before",
        "1440",
        "--follow-up-minutes-after",
        "60",
        "--follow-up-message",
        "Thanks for your time.",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "booking_page", id: "bkp_1" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({
      name: "Consult",
      mailbox: "hello@example.com",
      slug: "consult",
      duration_minutes: 30,
      timezone: "Europe/Lisbon",
      duration_options: [15, 30, 60],
      weekly_hours: weeklyHours,
      date_overrides: overrides,
      max_bookings_per_day: 4,
      max_bookings_per_week: 12,
      reminder_minutes_before: 1440,
      follow_up_minutes_after: 60,
      follow_up_message: "Thanks for your time.",
    });
  });

  test("turns booking page limits and emails off with none", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "booking-pages",
        "update",
        "bkp_1",
        "--duration-options",
        "none",
        "--max-bookings-per-day",
        "none",
        "--max-bookings-per-week",
        "none",
        "--reminder-minutes-before",
        "none",
        "--follow-up-minutes-after",
        "none",
        "--follow-up-message",
        "none",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "booking_page", id: "bkp_1" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(await readJsonBody(captured?.init)).toEqual({
      duration_options: [],
      max_bookings_per_day: null,
      max_bookings_per_week: null,
      reminder_minutes_before: null,
      follow_up_minutes_after: null,
      follow_up_message: null,
    });
  });

  test("refuses a reminder time the API does not offer", async () => {
    const stderr = createOutput();
    let called = false;
    const code = await runCli(
      ["booking-pages", "update", "bkp_1", "--reminder-minutes-before", "60,60"],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({});
        }),
      },
    );

    expect(code).toBe(1);
    expect(called).toBe(false);
    expect(stderr.text()).toContain(
      "--reminder-minutes-before takes up to three distinct integers from 5 to 10080",
    );
  });

  test("refuses weekly hours that are not intervals", async () => {
    const stderr = createOutput();
    const code = await runCli(
      ["booking-pages", "update", "bkp_1", "--weekly-hours", '[{"day":1,"start":"09:00"}]'],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => jsonResponse({})),
      },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("--weekly-hours must be a JSON array");
  });

  test("refuses booking page questions with an unknown type", async () => {
    const stderr = createOutput();
    let called = false;
    const code = await runCli(
      ["booking-pages", "update", "bkp_1", "--questions", '[{"label":"Age","type":"number"}]'],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => {
          called = true;
          return jsonResponse({});
        }),
      },
    );

    expect(code).toBe(1);
    expect(called).toBe(false);
    expect(stderr.text()).toContain("--questions must be a JSON array");
  });

  test("duplicates a booking page with a fixed date and default confirmation", async () => {
    let captured: CapturedRequest | undefined;
    const code = await runCli(
      [
        "booking-pages",
        "duplicate",
        "bkp_1",
        "--zoom-cloud-recording",
        "false",
        "--zoom-meeting-summary",
        "true",
        "--last-bookable-date",
        "2027-01-05",
        "--redirect-url",
        "none",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ id: "bkp_2", active: false });
        }),
      },
    );
    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/booking-pages/bkp_1/duplicate");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      zoom_cloud_recording: false,
      zoom_meeting_summary: true,
      last_bookable_date: "2027-01-05",
      redirect_url: null,
    });
  });

  test("reads a booking page's slots", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["booking-pages", "slots", "bkp_1", "--from", "2026-11-09T00:00:00Z", "--duration", "60"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "booking_page_slots",
            booking_page_id: "bkp_1",
            slots: [],
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.pathname).toBe("/api/v1/booking-pages/bkp_1/slots");
    expect(captured?.url.searchParams.get("from")).toBe("2026-11-09T00:00:00Z");
    expect(captured?.url.searchParams.has("to")).toBe(false);
    expect(captured?.url.searchParams.get("duration")).toBe("60");
    expect(JSON.parse(stdout.text()).object).toBe("booking_page_slots");
  });

  test("lists, gets, and updates booking pages", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "PATCH") {
        return jsonResponse({ object: "booking_page", id: "bkp_1", active: false });
      }
      return jsonResponse({
        data: [{ object: "booking_page", id: "bkp_1" }],
        pagination: { next_cursor: null, has_more: false },
      });
    });

    const listCode = await runCli(["booking-pages", "list", "--limit", "10", "--cursor", "cur_1"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch,
    });
    const getCode = await runCli(["booking-pages", "get", "bkp_1"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch,
    });
    const updateCode = await runCli(
      [
        "booking-pages",
        "update",
        "bkp_1",
        "--active",
        "false",
        "--conferencing-provider",
        "none",
        "--additional-attendees",
        "none",
        "--notify-host",
        "true",
        "--require-email-verification",
        "false",
        "--questions",
        "[]",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      },
    );

    expect(listCode).toBe(0);
    expect(getCode).toBe(0);
    expect(updateCode).toBe(0);
    expect(requests[0]?.url.pathname).toBe("/api/v1/booking-pages");
    expect(requests[0]?.url.searchParams.get("limit")).toBe("10");
    expect(requests[0]?.url.searchParams.get("cursor")).toBe("cur_1");
    expect(requests[1]?.url.pathname).toBe("/api/v1/booking-pages/bkp_1");
    expect(requests[1]?.init?.method).toBe("GET");
    expect(requests[2]?.init?.method).toBe("PATCH");
    expect(await readJsonBody(requests[2]?.init)).toEqual({
      conferencing_provider: null,
      active: false,
      additional_attendees: [],
      notify_host: true,
      require_email_verification: false,
      questions: [],
    });
  });

  test("deletes a booking page", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(["booking-pages", "delete", "bkp_1"], {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return new Response(null, { status: 204 });
      }),
    });

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("DELETE");
    expect(captured?.url.pathname).toBe("/api/v1/booking-pages/bkp_1");
    expect(JSON.parse(stdout.text())).toEqual({ ok: true, id: "bkp_1" });
  });

  test("creates a one-off booking link with ranges and unlimited bookings", async () => {
    const stdout = createOutput();
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "booking-links",
        "create",
        "--name",
        "Call with Sam",
        "--mailbox",
        "hello@example.com",
        "--duration-minutes",
        "30",
        "--timezone",
        "Europe/Lisbon",
        "--range",
        "2026-11-02T09:00:00Z/2026-11-02T12:00:00Z",
        "--range",
        "2026-11-03T09:00:00Z/2026-11-03T10:00:00Z",
        "--max-bookings",
        "unlimited",
        "--expires-at",
        "2026-11-10T00:00:00Z",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "booking_link", id: "bkp_link" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.url.href).toBe("https://shipmail.to/api/v1/booking-links");
    expect(captured?.init?.method).toBe("POST");
    expect(await readJsonBody(captured?.init)).toEqual({
      name: "Call with Sam",
      mailbox: "hello@example.com",
      duration_minutes: 30,
      timezone: "Europe/Lisbon",
      offered_ranges: [
        { start: "2026-11-02T09:00:00Z", end: "2026-11-02T12:00:00Z" },
        { start: "2026-11-03T09:00:00Z", end: "2026-11-03T10:00:00Z" },
      ],
      max_bookings: null,
      expires_at: "2026-11-10T00:00:00Z",
    });
    expect(JSON.parse(stdout.text()).id).toBe("bkp_link");
  });

  test("rejects a malformed booking link range", async () => {
    const stderr = createOutput();
    const code = await runCli(
      [
        "booking-links",
        "create",
        "--name",
        "Call",
        "--mailbox",
        "hello@example.com",
        "--duration-minutes",
        "30",
        "--timezone",
        "Europe/Lisbon",
        "--range",
        "2026-11-02T09:00:00Z",
      ],
      {
        stdout: createOutput().out,
        stderr: stderr.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async () => jsonResponse({})),
      },
    );
    expect(code).not.toBe(0);
    expect(stderr.text()).toContain("--range must be <start>/<end>");
  });

  test("lists, gets, updates, and revokes booking links", async () => {
    const requests: CapturedRequest[] = [];
    const fetch = stubFetch(async (input, init) => {
      requests.push({ url: new URL(String(input)), init });
      if (init?.method === "GET" && new URL(String(input)).pathname.endsWith("booking-links")) {
        return jsonResponse({
          data: [{ object: "booking_link", id: "bkp_link" }],
          pagination: { next_cursor: null, has_more: false },
        });
      }
      return jsonResponse({ object: "booking_link", id: "bkp_link" });
    });
    const run = (args: string[]): Promise<number> =>
      runCli(args, {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch,
      });

    expect(await run(["booking-links", "list", "--status", "open", "--limit", "10"])).toBe(0);
    expect(await run(["booking-links", "get", "bkp_link"])).toBe(0);
    expect(
      await run([
        "booking-links",
        "update",
        "bkp_link",
        "--range",
        "none",
        "--source-page",
        "bkp_page",
        "--max-bookings",
        "3",
        "--expires-at",
        "none",
      ]),
    ).toBe(0);
    expect(await run(["booking-links", "revoke", "bkp_link"])).toBe(0);

    expect(requests[0]?.url.pathname).toBe("/api/v1/booking-links");
    expect(requests[0]?.url.searchParams.get("status")).toBe("open");
    expect(requests[0]?.url.searchParams.get("limit")).toBe("10");
    expect(requests[1]?.url.pathname).toBe("/api/v1/booking-links/bkp_link");
    expect(requests[1]?.init?.method).toBe("GET");
    expect(requests[2]?.init?.method).toBe("PATCH");
    expect(await readJsonBody(requests[2]?.init)).toEqual({
      offered_ranges: null,
      source_page_id: "bkp_page",
      max_bookings: 3,
      expires_at: null,
    });
    expect(requests[3]?.init?.method).toBe("POST");
    expect(requests[3]?.url.pathname).toBe("/api/v1/booking-links/bkp_link/revoke");
  });

  test("rejects an unknown booking link status", async () => {
    const code = await runCli(["booking-links", "list", "--status", "used"], {
      stdout: createOutput().out,
      stderr: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async () => jsonResponse({})),
    });
    expect(code).not.toBe(0);
  });

  test("creates a webhook with an authorization header value", async () => {
    let captured: CapturedRequest | undefined;
    const stdout = createOutput();

    const code = await runCli(
      [
        "webhooks",
        "create",
        "--url",
        "https://example.com/hook",
        "--events",
        "message.received",
        "--authorization",
        "Bearer key_123",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "webhook", id: "whk_123", has_authorization: true });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      url: "https://example.com/hook",
      events: ["message.received"],
      authorization: "Bearer key_123",
    });
    expect(JSON.parse(stdout.text()).has_authorization).toBe(true);
  });

  test("replaces a webhook authorization", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      ["webhooks", "update", "whk_123", "--authorization", "Bearer key_456"],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "webhook", id: "whk_123", has_authorization: true });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("PATCH");
    expect(captured?.url.pathname).toBe("/api/v1/webhooks/whk_123");
    expect(JSON.parse(String(captured?.init?.body))).toEqual({ authorization: "Bearer key_456" });
  });

  test("clears a webhook authorization", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(["webhooks", "update", "whk_123", "--clear-authorization"], {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        captured = { url: new URL(String(input)), init };
        return jsonResponse({ object: "webhook", id: "whk_123", has_authorization: false });
      }),
    });

    expect(code).toBe(0);
    expect(JSON.parse(String(captured?.init?.body))).toEqual({ authorization: null });
  });

  test("rejects --authorization with --clear-authorization", async () => {
    const stderr = createOutput();

    const code = await runCli(
      ["webhooks", "update", "whk_123", "--authorization", "Bearer key", "--clear-authorization"],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Use --authorization or --clear-authorization, not both.");
  });

  test("creates a webhook with a Standard Webhooks secret", async () => {
    let captured: CapturedRequest | undefined;

    const code = await runCli(
      [
        "webhooks",
        "create",
        "--url",
        "https://example.com/hook",
        "--events",
        "message.received",
        "--standard-webhooks-secret",
        "whsec_abc",
      ],
      {
        stdout: createOutput().out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "webhook", id: "whk_123" });
        }),
      },
    );

    expect(code).toBe(0);
    expect(JSON.parse(String(captured?.init?.body))).toEqual({
      url: "https://example.com/hook",
      events: ["message.received"],
      standard_webhooks_secret: "whsec_abc",
    });
  });

  test("turns webhook reply text on at creation and off on update", async () => {
    const bodies: unknown[] = [];
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ object: "webhook", id: "whk_123" });
      }),
    };

    expect(
      await runCli(
        [
          "webhooks",
          "create",
          "--url",
          "https://example.com/hook",
          "--events",
          "message.received",
          "--include-reply-text",
        ],
        options,
      ),
    ).toBe(0);
    expect(
      await runCli(["webhooks", "update", "whk_123", "--include-reply-text", "false"], options),
    ).toBe(0);
    expect(bodies).toEqual([
      {
        url: "https://example.com/hook",
        events: ["message.received"],
        include_reply_text: true,
      },
      { include_reply_text: false },
    ]);
  });

  test("limits a webhook to authenticated senders and lifts the limit", async () => {
    const bodies: unknown[] = [];
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ object: "webhook", id: "whk_123" });
      }),
    };

    expect(
      await runCli(
        [
          "webhooks",
          "create",
          "--url",
          "https://example.com/hook",
          "--events",
          "message.received",
          "--authenticated-senders-only",
        ],
        options,
      ),
    ).toBe(0);
    expect(
      await runCli(
        ["webhooks", "update", "whk_123", "--authenticated-senders-only", "false"],
        options,
      ),
    ).toBe(0);
    expect(bodies).toEqual([
      {
        url: "https://example.com/hook",
        events: ["message.received"],
        authenticated_senders_only: true,
      },
      { authenticated_senders_only: false },
    ]);
  });

  test("sets, replaces and clears webhook allowed senders", async () => {
    const bodies: unknown[] = [];
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ object: "webhook", id: "whk_123" });
      }),
    };

    expect(
      await runCli(
        [
          "webhooks",
          "create",
          "--url",
          "https://example.com/hook",
          "--events",
          "message.received",
          "--allowed-sender",
          "jane@customer.com",
          "--allowed-sender",
          "customer.org",
        ],
        options,
      ),
    ).toBe(0);
    expect(
      await runCli(["webhooks", "update", "whk_123", "--allowed-sender", "acme.com"], options),
    ).toBe(0);
    expect(
      await runCli(["webhooks", "update", "whk_123", "--clear-allowed-senders"], options),
    ).toBe(0);
    expect(bodies).toEqual([
      {
        url: "https://example.com/hook",
        events: ["message.received"],
        allowed_senders: ["jane@customer.com", "customer.org"],
      },
      { allowed_senders: ["acme.com"] },
      { allowed_senders: null },
    ]);
  });

  test("rejects --allowed-sender with --clear-allowed-senders", async () => {
    const stderr = createOutput();

    const code = await runCli(
      ["webhooks", "update", "whk_123", "--allowed-sender", "acme.com", "--clear-allowed-senders"],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Use --allowed-sender or --clear-allowed-senders, not both.");
  });

  test("replaces and clears a webhook Standard Webhooks secret", async () => {
    const bodies: unknown[] = [];
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse({ object: "webhook", id: "whk_123" });
      }),
    };

    expect(
      await runCli(
        ["webhooks", "update", "whk_123", "--standard-webhooks-secret", "whsec_abc"],
        options,
      ),
    ).toBe(0);
    expect(
      await runCli(["webhooks", "update", "whk_123", "--clear-standard-webhooks-secret"], options),
    ).toBe(0);
    expect(bodies).toEqual([
      { standard_webhooks_secret: "whsec_abc" },
      { standard_webhooks_secret: null },
    ]);
  });

  test("rejects --standard-webhooks-secret with --clear-standard-webhooks-secret", async () => {
    const stderr = createOutput();

    const code = await runCli(
      [
        "webhooks",
        "update",
        "whk_123",
        "--standard-webhooks-secret",
        "whsec_abc",
        "--clear-standard-webhooks-secret",
      ],
      { stderr: stderr.out, env: { SHIPMAIL_API_KEY: "sm_live_test" } },
    );

    expect(code).toBe(1);
    expect(stderr.text()).toContain(
      "Use --standard-webhooks-secret or --clear-standard-webhooks-secret, not both.",
    );
  });

  test("rejects a webhook update without options", async () => {
    const stderr = createOutput();

    const code = await runCli(["webhooks", "update", "whk_123"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Nothing to update.");
  });

  test("replays a webhook delivery with an idempotency key", async () => {
    let captured: CapturedRequest | undefined;
    const stdout = createOutput();

    const code = await runCli(
      ["webhooks", "replay-delivery", "whk_123", "dlv_123", "--idempotency-key", "replay-123"],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({
            object: "webhook_delivery",
            id: "dlv_replay",
            replayed_from_delivery_id: "dlv_123",
          });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/webhooks/whk_123/deliveries/dlv_123/replay");
    expect(new Headers(captured?.init?.headers).get("idempotency-key")).toBe("replay-123");
    expect(JSON.parse(stdout.text()).id).toBe("dlv_replay");
  });

  test("creates an event queue with filters", async () => {
    let captured: CapturedRequest | undefined;
    const stdout = createOutput();

    const code = await runCli(
      [
        "event-queues",
        "create",
        "--events",
        "message.received,message.bounced",
        "--description",
        "Inbound for my agent",
        "--mailbox-id",
        "mbx_1",
        "--mailbox-id",
        "mbx_2",
        "--authenticated-senders-only",
        "--allowed-sender",
        "customer.com",
      ],
      {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          captured = { url: new URL(String(input)), init };
          return jsonResponse({ object: "event_queue", id: "evq_123" }, { status: 201 });
        }),
      },
    );

    expect(code).toBe(0);
    expect(captured?.init?.method).toBe("POST");
    expect(captured?.url.pathname).toBe("/api/v1/event-queues");
    expect(await readJsonBody(captured?.init)).toEqual({
      events: ["message.received", "message.bounced"],
      description: "Inbound for my agent",
      mailbox_ids: ["mbx_1", "mbx_2"],
      authenticated_senders_only: true,
      allowed_senders: ["customer.com"],
    });
    expect(JSON.parse(stdout.text()).id).toBe("evq_123");
  });

  test("rejects an event queue with an unknown event type", async () => {
    const stderr = createOutput();
    const code = await runCli(["event-queues", "create", "--events", "message.nope"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Invalid webhook event type: message.nope.");
  });

  test("lists, gets and deletes event queues", async () => {
    const requests: CapturedRequest[] = [];
    const stdout = createOutput();
    const options = {
      stdout: stdout.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        requests.push({ url: new URL(String(input)), init });
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return jsonResponse({ object: "event_queue", id: "evq_123" });
      }),
    };

    expect(await runCli(["event-queues", "list", "--limit", "10"], options)).toBe(0);
    expect(await runCli(["event-queues", "get", "evq_123"], options)).toBe(0);
    expect(await runCli(["event-queues", "delete", "evq_123"], options)).toBe(0);

    expect(requests[0]?.url.pathname).toBe("/api/v1/event-queues");
    expect(requests[0]?.url.searchParams.get("limit")).toBe("10");
    expect(requests[1]?.init?.method).toBe("GET");
    expect(requests[1]?.url.pathname).toBe("/api/v1/event-queues/evq_123");
    expect(requests[2]?.init?.method).toBe("DELETE");
    expect(requests[2]?.url.pathname).toBe("/api/v1/event-queues/evq_123");
    expect(stdout.text()).toContain('"ok": true');
  });

  test("reads and acknowledges event queue events", async () => {
    const requests: CapturedRequest[] = [];
    const options = {
      stdout: createOutput().out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        requests.push({ url: new URL(String(input)), init });
        if (init?.method === "POST") return jsonResponse({ acknowledged: 2 });
        return jsonResponse({ data: [], has_more: false });
      }),
    };

    expect(await runCli(["event-queues", "events", "evq_123", "--limit", "100"], options)).toBe(0);
    expect(await runCli(["event-queues", "ack", "evq_123", "evt_1", "evt_2"], options)).toBe(0);

    expect(requests[0]?.url.pathname).toBe("/api/v1/event-queues/evq_123/events");
    expect(requests[0]?.url.searchParams.get("limit")).toBe("100");
    expect(requests[1]?.init?.method).toBe("POST");
    expect(requests[1]?.url.pathname).toBe("/api/v1/event-queues/evq_123/events/ack");
    expect(await readJsonBody(requests[1]?.init)).toEqual({ event_ids: ["evt_1", "evt_2"] });
  });

  test("requires an event id to acknowledge", async () => {
    const stderr = createOutput();
    const code = await runCli(["event-queues", "ack", "evq_123"], {
      stderr: stderr.out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
    });

    expect(code).toBe(1);
    expect(stderr.text()).toContain("Provide at least one event id.");
  });

  describe("outreach batches", () => {
    const env = { SHIPMAIL_API_KEY: "sm_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };

    function writeBatchFile(body: unknown): { readonly path: string; readonly dir: string } {
      const dir = mkdtempSync(join(tmpdir(), "shipmail-batch-"));
      const path = join(dir, "batch.json");
      writeFileSync(path, JSON.stringify(body));
      return { path, dir };
    }

    test("sends a batch from a file and prints one line per item", async () => {
      const message = {
        mailbox_id: "mbx_1",
        to: ["a@client.com"],
        subject: "Hi",
        text: "Hello",
        client_reference: "lead-1",
        track_reply: true,
      };
      const file = writeBatchFile([message, message, message]);
      let captured: CapturedRequest | undefined;
      const stdout = createOutput();
      try {
        const code = await runCli(
          ["messages", "send-batch", "--messages", `@${file.path}`, "--idempotency-key", "batch-1"],
          {
            stdout: stdout.out,
            env,
            fetch: stubFetch(async (input, init) => {
              captured = { url: new URL(String(input)), init };
              return jsonResponse({
                object: "message_batch",
                batch_id: "msgb_abc",
                data: [
                  { object: "message", id: "msg_1", status: "sent", batch_id: "msgb_abc" },
                  {
                    object: "held_message",
                    status: "held_for_review",
                    draft_id: "drf_1",
                    mailbox_id: "mbx_1",
                    external_recipients: ["a@client.com"],
                    client_reference: "lead-1",
                    batch_id: "msgb_abc",
                  },
                  {
                    object: "error",
                    index: 2,
                    status: 409,
                    error: { type: "conflict", message: "Already held in another mailbox." },
                  },
                ],
              });
            }),
          },
        );
        expect(code).toBe(0);
      } finally {
        rmSync(file.dir, { recursive: true, force: true });
      }
      expect(captured?.url.pathname).toBe("/v1/messages/batch");
      expect(captured?.init?.method).toBe("POST");
      expect(headersFrom(captured?.init).get("Idempotency-Key")).toBe("batch-1");
      expect(await readJsonBody(captured?.init)).toEqual({
        messages: [message, message, message],
      });
      expect(stdout.text()).toBe(
        [
          "Batch msgb_abc: 3 items",
          "0 sent msg_1",
          "1 held for review, not sent: draft drf_1. Outside recipients: a@client.com",
          "2 refused 409 conflict: Already held in another mailbox.",
          "",
        ].join("\n"),
      );
    });

    test("refuses a batch that is not a non-empty array", async () => {
      const file = writeBatchFile([]);
      const stderr = createOutput();
      try {
        const code = await runCli(["messages", "send-batch", "--messages", `@${file.path}`], {
          stderr: stderr.out,
          env,
          fetch: stubFetch(async () => {
            throw new Error("no request expected");
          }),
        });
        expect(code).toBe(1);
      } finally {
        rmSync(file.dir, { recursive: true, force: true });
      }
      expect(stderr.text()).toContain("--messages must be a JSON array of 1 to 50");
    });

    test("lists the messages of a batch", async () => {
      let url: URL | undefined;
      const code = await runCli(["messages", "list", "--batch-id", "msgb_abc"], {
        stdout: createOutput().out,
        env,
        fetch: stubFetch(async (input) => {
          url = new URL(String(input));
          return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
        }),
      });
      expect(code).toBe(0);
      expect(url?.searchParams.has("mailbox_id")).toBe(false);
      expect(url?.searchParams.get("batch_id")).toBe("msgb_abc");
    });

    test("lists who has not replied to a batch without a mailbox id", async () => {
      let url: URL | undefined;
      const code = await runCli(
        [
          "threads",
          "list",
          "--batch-id",
          "msgb_abc",
          "--attention-state",
          "waiting_on_them,follow_up_due",
          "--before",
          "2026-11-05T00:00:00Z",
        ],
        {
          stdout: createOutput().out,
          env,
          fetch: stubFetch(async (input) => {
            url = new URL(String(input));
            return jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false } });
          }),
        },
      );
      expect(code).toBe(0);
      expect(url?.pathname).toBe("/v1/threads");
      expect(url?.searchParams.has("mailbox_id")).toBe(false);
      expect(url?.searchParams.get("batch_id")).toBe("msgb_abc");
      expect(url?.searchParams.get("attention_state")).toBe("waiting_on_them,follow_up_due");
      expect(url?.searchParams.get("before")).toBe("2026-11-05T00:00:00Z");
    });

    test("threads list needs a mailbox or a batch and known states", async () => {
      const missing = createOutput();
      expect(await runCli(["threads", "list"], { stderr: missing.out, env })).toBe(1);
      expect(missing.text()).toContain("Provide --mailbox-id or --batch-id.");

      const invalid = createOutput();
      expect(
        await runCli(["threads", "list", "--mailbox-id", "mbx_1", "--attention-state", "late"], {
          stderr: invalid.out,
          env,
        }),
      ).toBe(1);
      expect(invalid.text()).toContain("--attention-state must be one of: needs_reply");
    });
  });
});

describe("skills install", () => {
  const skill = "---\nname: shipmail\ndescription: Email for agents.\n---\n\n# Shipmail\n";

  test("writes the skill for Claude Code, Codex and Cursor in the project, then reports it up to date", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-skills-"));
    try {
      const requested: string[] = [];
      const fetch = stubFetch((input) => {
        requested.push(String(input));
        return new Response(skill);
      });
      const first = createOutput();
      expect(
        await runCli(["skills", "install"], { stdout: first.out, env: {}, fetch, cwd: dir }),
      ).toBe(0);
      expect(requested).toEqual(["https://shipmail.to/skill.md"]);
      for (const path of [".claude/skills/shipmail/SKILL.md", ".agents/skills/shipmail/SKILL.md"]) {
        expect(await Bun.file(join(dir, path)).text()).toBe(skill);
        expect(first.text()).toContain(`Installed: ${join(dir, path)}`);
      }

      const second = createOutput();
      expect(
        await runCli(["skills", "install"], { stdout: second.out, env: {}, fetch, cwd: dir }),
      ).toBe(0);
      expect(second.text()).toContain(
        `Up to date: ${join(dir, ".claude/skills/shipmail/SKILL.md")}`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("--global writes to the home folder", async () => {
    const home = mkdtempSync(join(tmpdir(), "shipmail-skills-home-"));
    try {
      const out = createOutput();
      const fetch = stubFetch(() => new Response(skill));
      expect(
        await runCli(["skills", "install", "--global"], {
          stdout: out.out,
          env: {},
          fetch,
          homeDir: home,
          cwd: "/nonexistent",
        }),
      ).toBe(0);
      expect(await Bun.file(join(home, ".agents/skills/shipmail/SKILL.md")).text()).toBe(skill);
      expect(out.text()).toContain("on this computer");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("refuses a download that is not the Shipmail skill and writes nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-skills-"));
    try {
      const err = createOutput();
      const fetch = stubFetch(() => new Response("<html>login</html>"));
      expect(
        await runCli(["skills", "install"], { stderr: err.out, env: {}, fetch, cwd: dir }),
      ).not.toBe(0);
      expect(err.text()).toContain("did not return the Shipmail skill");
      expect(await Bun.file(join(dir, ".claude/skills/shipmail/SKILL.md")).exists()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("newsletter flows", () => {
  const graph = {
    trigger: { kind: "api" },
    first: "stp_000000000001",
    steps: {
      stp_000000000001: { kind: "email", newsletterId: "nws_1", next: "stp_000000000002" },
      stp_000000000002: {
        kind: "condition",
        condition: { kind: "clicked", stepId: null },
        yes: "stp_000000000003",
        no: null,
        then: "stp_000000000004",
      },
      stp_000000000003: { kind: "exit" },
      stp_000000000004: { kind: "wait", minutes: 60, from: "last_email", next: "stp_000000000005" },
      stp_000000000005: { kind: "set_field", key: "plan", value: null, next: null },
    },
  };
  const emails = { nws_1: "2026-11-25T10:00:00.000Z" };
  const startResults = {
    data: [
      { subscriber_id: "audmem_1", status: "started" },
      { subscriber_id: "audmem_2", status: "refused_by_key" },
    ],
  };

  const cases = [
    {
      args: ["save-draft", "nwsflow_1", "--revision", "1", "--graph", JSON.stringify(graph)],
      method: "PUT",
      path: "/nwsflow_1/draft",
      body: { revision: 1, graph },
      result: { revision: 2 },
    },
    {
      args: [
        "publish",
        "nwsflow_1",
        "--revision",
        "2",
        "--email-updated-at",
        JSON.stringify(emails),
        "--move-runs",
        "false",
      ],
      method: "POST",
      path: "/nwsflow_1/publish",
      body: { revision: 2, email_updated_at: emails, move_runs: false },
      result: { moved_runs: 0 },
    },
    {
      args: ["update-email", "nwsflow_1", "nws_1", "--markdown", "Hello", "--clear-preview-text"],
      method: "PATCH",
      path: "/nwsflow_1/emails/nws_1",
      body: { content_markdown: "Hello", preview_text: null },
      result: { newsletter_id: "nws_1" },
    },
    {
      args: [
        "start-runs",
        "nwsflow_1",
        "--subscriber-id",
        "audmem_1",
        "--subscriber-id",
        "audmem_2",
      ],
      method: "POST",
      path: "/nwsflow_1/runs",
      body: { subscriber_ids: ["audmem_1", "audmem_2"] },
      result: startResults,
    },
  ];

  for (const { args, method, path, body, result } of cases) {
    test(`routes ${args[0]} and prints its result`, async () => {
      const stdout = createOutput();
      const code = await runCli(["newsletter-flows", ...args], {
        stdout: stdout.out,
        env: { SHIPMAIL_API_KEY: "sm_live_test" },
        fetch: stubFetch(async (input, init) => {
          expect(new URL(String(input)).pathname).toBe(`/api/v1/newsletter-flows${path}`);
          expect(init?.method).toBe(method);
          expect(await readJsonBody(init)).toEqual(body);
          return jsonResponse(result);
        }),
      });
      expect(code).toBe(0);
      expect(JSON.parse(stdout.text())).toEqual(result);
    });
  }

  test("lists filtered runs and stops a run on an empty response", async () => {
    const stdout = createOutput();
    const environment = { SHIPMAIL_API_KEY: "sm_live_test" };
    const list = await runCli(
      [
        "newsletter-flows",
        "list-runs",
        "nwsflow_1",
        "--state",
        "waiting",
        "--subscriber-id",
        "audmem_1",
        "--limit",
        "10",
      ],
      {
        stdout: stdout.out,
        env: environment,
        fetch: stubFetch((input, init) => {
          const url = new URL(String(input));
          expect(init?.method).toBe("GET");
          expect(url.pathname).toBe("/api/v1/newsletter-flows/nwsflow_1/runs");
          expect(Object.fromEntries(url.searchParams)).toEqual({
            state: "waiting",
            subscriber_id: "audmem_1",
            limit: "10",
          });
          return jsonResponse({ data: [] });
        }),
      },
    );
    expect(list).toBe(0);
    const stop = await runCli(["newsletter-flows", "stop-run", "nwsflow_1", "nwsrun_1"], {
      stdout: stdout.out,
      env: environment,
      fetch: stubFetch((input, init) => {
        expect(init?.method).toBe("DELETE");
        expect(new URL(String(input)).pathname).toBe(
          "/api/v1/newsletter-flows/nwsflow_1/runs/nwsrun_1",
        );
        return new Response(null, { status: 204 });
      }),
    });
    expect(stop).toBe(0);
    expect(stdout.text()).toContain("nwsrun_1");
  });
});

test("audience design commands and newsletter preview send the design request", async () => {
  const requests: { method: string | undefined; path: string; body: string | null }[] = [];
  const stdout = createOutput();
  const stderr = createOutput();
  const run = (args: string[]): Promise<number> =>
    runCli(args, {
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      stdout: stdout.out,
      stderr: stderr.out,
      fetch: stubFetch((url, init) => {
        requests.push({
          method: init?.method,
          path: new URL(String(url)).pathname,
          body: typeof init?.body === "string" ? init.body : null,
        });
        return Response.json({});
      }),
    });
  const json = JSON.stringify(designFixture);
  expect(await run(["audiences", "design", "get", "aud_123"])).toBe(0);
  expect(await run(["audiences", "design", "update", "aud_123", "--design", json])).toBe(0);
  expect(await run(["audiences", "design", "publish", "aud_123"])).toBe(1);
  expect(await run(["audiences", "design", "publish", "aud_123", "--design", json])).toBe(0);
  expect(await run(["newsletters", "preview", "nws_123", "--design", json])).toBe(0);
  expect(await run(["audiences", "design", "update", "aud_123", "--design", "{}"])).toBe(1);
  expect(requests).toEqual([
    { method: "GET", path: "/api/v1/audiences/aud_123/design", body: null },
    { method: "PUT", path: "/api/v1/audiences/aud_123/design", body: json },
    {
      method: "POST",
      path: "/api/v1/audiences/aud_123/design/publish",
      body: JSON.stringify({ expected_draft: designFixture }),
    },
    {
      method: "POST",
      path: "/api/v1/newsletters/nws_123/preview",
      body: JSON.stringify({ design: designFixture }),
    },
  ]);
});

test("bookings list forwards booking history filters", async () => {
  const { out } = createOutput();
  const code = await runCli(
    ["bookings", "list", "--booking-page-id", "bkp_123", "--status", "cancelled", "--limit", "3"],
    {
      stdout: out,
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      fetch: stubFetch(async (input, init) => {
        const url = new URL(String(input));
        expect(url.pathname).toBe("/api/v1/bookings");
        expect(init?.method).toBe("GET");
        expect(url.searchParams.get("booking_page_id")).toBe("bkp_123");
        expect(url.searchParams.get("status")).toBe("cancelled");
        expect(url.searchParams.get("limit")).toBe("3");
        return jsonResponse({
          data: [],
          pagination: { next_cursor: null, has_more: false, limit: 3 },
        });
      }),
    },
  );
  expect(code).toBe(0);
});

describe("shipmail files", () => {
  const env = { SHIPMAIL_API_KEY: "sm_live_test", SHIPMAIL_BASE_URL: "https://api.shipmail.to/v1" };
  const item = { object: "file_item", id: "dri_file0000001", name: "Plan.pdf", status: "ready" };

  async function run(
    args: readonly string[],
    answer: (url: URL, init: RequestInit | undefined) => Response,
  ): Promise<{ code: number; text: string; requests: CapturedRequest[] }> {
    const stdout = createOutput();
    const stderr = createOutput();
    const requests: CapturedRequest[] = [];
    const code = await runCli([...args], {
      stdout: stdout.out,
      stderr: stderr.out,
      env,
      fetch: stubFetch((input, init) => {
        const url = new URL(String(input));
        requests.push({ url, init });
        return answer(url, init);
      }),
    });
    return { code, text: stdout.text() + stderr.text(), requests };
  }

  test("lists, reads, creates, moves and trashes Team items", async () => {
    const answer = (url: URL) =>
      url.pathname === "/v1/files"
        ? jsonResponse({ data: [], pagination: { next_cursor: null, has_more: false, limit: 5 } })
        : jsonResponse(item);
    const calls = [
      ["files", "ls", "--folder", "dri_folder000001", "--limit", "5"],
      ["files", "get", "dri_file0000001"],
      ["files", "mkdir", "Q1", "--parent", "dri_folder000001"],
      ["files", "mv", "dri_file0000001", "--parent", "root", "--name", "Q1.pdf"],
      ["files", "rm", "dri_file0000001"],
    ];
    const sent: [string | undefined, string, unknown][] = [];
    for (const args of calls) {
      const result = await run(args, answer);
      expect(result.code).toBe(0);
      for (const { url, init } of result.requests) {
        sent.push([
          init?.method,
          `${url.pathname}${url.search}`,
          typeof init?.body === "string" ? JSON.parse(init.body) : null,
        ]);
      }
    }
    expect(sent).toEqual([
      ["GET", "/v1/files?folder_id=dri_folder000001&limit=5", null],
      ["GET", "/v1/files/dri_file0000001", null],
      ["POST", "/v1/files/folders", { name: "Q1", parent_id: "dri_folder000001" }],
      ["PATCH", "/v1/files/dri_file0000001", { name: "Q1.pdf", parent_id: null }],
      ["DELETE", "/v1/files/dri_file0000001", null],
    ]);
  });

  test("mv needs a name or a parent", async () => {
    const result = await run(["files", "mv", "dri_file0000001"], () => jsonResponse(item));
    expect(result.code).toBe(1);
    expect(result.text).toContain("Pass --name, --parent, or both.");
    expect(result.requests).toEqual([]);
  });

  test("reads a 2 GiB upload in bounded chunks and rejects larger files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    const path = join(dir, "large.bin");
    const file = await fsPromises.open(path, "w+");
    const limit = 2 * 1024 ** 3;
    const read = spyOn(Object.getPrototypeOf(file), "read").mockImplementation(
      async (chunk: Uint8Array) => {
        if (chunk.byteLength > 8 * 1024 ** 2) throw new Error("Unbounded read");
        return { bytesRead: chunk.byteLength, buffer: chunk };
      },
    );
    try {
      await file.truncate(limit);
      const result = await run(["files", "upload", path], () =>
        jsonResponse({ error: "refused" }, { status: 403 }),
      );
      expect(JSON.parse(String(result.requests[0]?.init?.body)).size_bytes).toBe(limit);
      expect(read.mock.calls.length).toBeGreaterThan(1);
      await file.truncate(limit + 1);
      const tooLarge = await run(["files", "upload", path], () => jsonResponse(item));
      expect(tooLarge.requests).toEqual([]);
      expect(tooLarge.text).toContain("2 GB");
    } finally {
      read.mockRestore();
      await file.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("uploads a local file part by part", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const path = join(dir, "notes.txt");
      writeFileSync(path, "hello");
      const result = await run(["files", "upload", path, "--parent", "dri_folder000001"], (url) => {
        if (url.hostname === "storage.test") return new Response(null, { status: 200 });
        if (url.pathname === "/v1/files/uploads") {
          return jsonResponse({
            object: "file_upload",
            id: "dri_upload000001",
            item,
            part_size_bytes: 33_554_432,
            part_count: 1,
            expires_at: "2026-12-07T16:00:00.000Z",
          });
        }
        if (url.pathname.endsWith("/parts")) {
          return jsonResponse({
            object: "file_upload_part",
            part_number: 1,
            method: "PUT",
            url: "https://storage.test/part/1",
            size_bytes: 5,
            headers: { "Content-MD5": "XUFAKrxLKna5cZ2REBfFkg==" },
          });
        }
        return jsonResponse(item);
      });
      expect(result.code).toBe(0);
      expect(await readJsonBody(result.requests[0]?.init)).toEqual({
        name: "notes.txt",
        size_bytes: 5,
        content_type: "text/plain",
        parent_id: "dri_folder000001",
      });
      expect(await readJsonBody(result.requests[1]?.init)).toEqual({
        part_number: 1,
        content_md5: "XUFAKrxLKna5cZ2REBfFkg==",
      });
      const put = result.requests[2];
      expect(put?.url.href).toBe("https://storage.test/part/1");
      expect(headersFrom(put?.init).get("authorization")).toBeNull();
      expect(await new Response(put?.init?.body).text()).toBe("hello");
      expect(result.requests[3]?.url.pathname).toBe("/v1/files/uploads/dri_upload000001/complete");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  async function inDirectory<T>(dir: string, work: () => Promise<T>): Promise<T> {
    const previous = process.cwd();
    process.chdir(dir);
    try {
      return await work();
    } finally {
      process.chdir(previous);
    }
  }

  function downloadAnswer(url: URL): Response {
    if (url.hostname === "storage.test") return new Response("new bytes");
    if (url.pathname.endsWith("/download")) {
      return jsonResponse({
        object: "file_download",
        url: "https://storage.test/object?sig=1",
        expires_at: "2026-12-07T10:05:00.000Z",
      });
    }
    return jsonResponse({ object: "file_item", id: "dri_file0000001", name: "Plan.pdf" });
  }

  test("a failed local write leaves no partial file and preserves an explicit destination", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    const output = join(dir, "existing.pdf");
    writeFileSync(output, "old");
    const write = spyOn(fsPromises, "writeFile").mockImplementation(async (path) => {
      writeFileSync(String(path), "partial");
      throw new Error("Disk full");
    });
    try {
      for (const args of [[], ["--output", output]]) {
        const result = await inDirectory(dir, () =>
          run(["files", "download", "dri_file0000001", ...args], downloadAnswer),
        );
        expect(result.text).toContain("Disk full");
        expect(readdirSync(dir)).toEqual(["existing.pdf"]);
        expect(await Bun.file(output).text()).toBe("old");
      }
    } finally {
      write.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("downloads under the file's name when no local file has it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const result = await inDirectory(dir, () =>
        run(["files", "download", "dri_file0000001"], downloadAnswer),
      );
      expect(result.code).toBe(0);
      expect(result.text).toBe("Plan.pdf\n");
      expect(await Bun.file(join(dir, "Plan.pdf")).text()).toBe("new bytes");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("never replaces a local file of the same name without --output", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      await Bun.write(join(dir, "Plan.pdf"), "local copy");
      const result = await inDirectory(dir, () =>
        run(["files", "download", "dri_file0000001"], downloadAnswer),
      );
      expect(result.code).not.toBe(0);
      expect(result.text).toContain("Plan.pdf already exists. Pass --output <path>");
      expect(await Bun.file(join(dir, "Plan.pdf")).text()).toBe("local copy");
      expect(result.requests.some(({ url }) => url.hostname === "storage.test")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps a local file that appears while the download runs", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const result = await inDirectory(dir, () =>
        run(["files", "download", "dri_file0000001"], (url) => {
          if (url.hostname === "storage.test") writeFileSync(join(dir, "Plan.pdf"), "local copy");
          return downloadAnswer(url);
        }),
      );
      expect(result.code).not.toBe(0);
      expect(result.text).toContain("Plan.pdf already exists. Pass --output <path>");
      expect(readdirSync(dir)).toEqual(["Plan.pdf"]);
      expect(await Bun.file(join(dir, "Plan.pdf")).text()).toBe("local copy");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps a local file that appears before a download fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const result = await inDirectory(dir, () =>
        run(["files", "download", "dri_file0000001"], (url) => {
          if (url.hostname !== "storage.test") return downloadAnswer(url);
          writeFileSync(join(dir, "Plan.pdf"), "local copy");
          return new Response(null, { status: 403 });
        }),
      );
      expect(result.code).not.toBe(0);
      expect(readdirSync(dir)).toEqual(["Plan.pdf"]);
      expect(await Bun.file(join(dir, "Plan.pdf")).text()).toBe("local copy");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("an explicit download never replaces a symbolic link or its target", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const target = join(dir, "target.pdf");
      const output = join(dir, "link.pdf");
      writeFileSync(target, "original");
      symlinkSync(target, output);
      const result = await run(
        ["files", "download", "dri_file0000001", "--output", output],
        downloadAnswer,
      );
      expect(result.code).not.toBe(0);
      expect(await Bun.file(output).text()).toBe("original");
      expect(await Bun.file(target).text()).toBe("original");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("downloads to --output without sending the key to storage", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shipmail-files-"));
    try {
      const output = join(dir, "copy.pdf");
      const result = await run(
        ["files", "download", "dri_file0000001", "--output", output],
        (url) =>
          url.hostname === "storage.test"
            ? new Response("pdf bytes")
            : jsonResponse({
                object: "file_download",
                url: "https://storage.test/object?sig=1",
                expires_at: "2026-12-07T10:05:00.000Z",
              }),
      );
      expect(result.code).toBe(0);
      expect(result.text).toBe(`${output}\n`);
      expect(await Bun.file(output).text()).toBe("pdf bytes");
      expect(headersFrom(result.requests[1]?.init).get("authorization")).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("website, author and picture commands send the request and save pictures as files", async () => {
  const dir = await fsPromises.mkdtemp(join(tmpdir(), "shipmail-preview-"));
  const requests: { method: string | undefined; path: string; body: unknown }[] = [];
  const stdout = createOutput();
  const run = (...args: string[]): Promise<number> =>
    runCli(args, {
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      stdout: stdout.out,
      stderr: createOutput().out,
      fetch: stubFetch((url, init) => {
        const target = new URL(String(url));
        requests.push({
          method: init?.method,
          path: target.pathname + target.search,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
        const image = { view: "phone", parts: 2, width: 390, height: 1, mime_type: "image/jpeg" };
        return Response.json({
          object: "newsletter_preview_images",
          truncated: false,
          images: [1, 2].map((part) => ({ ...image, part, data: btoa(`part ${part}`) })),
        });
      }),
    });
  const changes = { title: null, design: { layout: "list" } };
  try {
    expect(
      await run("audiences", "website", "update", "aud_1", "--changes", JSON.stringify(changes)),
    ).toBe(0);
    expect(
      await run("audiences", "website", "update", "aud_1", "--changes", '{"design":{"layout":1}}'),
    ).toBe(1);
    expect(await run("audiences", "website", "domain", "set", "aud_1", "news.acme.com")).toBe(0);
    expect(
      await run("audiences", "authors", "update", "aud_1", "author_1", "--photo-url", "none"),
    ).toBe(0);
    expect(await run("audiences", "authors", "update", "aud_1", "author_1")).toBe(1);
    expect(await run("newsletters", "starting-points", "layouts", "launch")).toBe(0);
    expect(await run("newsletters", "update", "nws_1", "--author-id", "none")).toBe(0);
    const before = stdout.text().length;
    expect(
      await run("newsletters", "preview-images", "nws_1", "--views", "phone", "--output-dir", dir),
    ).toBe(0);
    expect(requests).toEqual([
      { method: "PATCH", path: "/api/v1/audiences/aud_1/website", body: changes },
      {
        method: "PUT",
        path: "/api/v1/audiences/aud_1/website/domain",
        body: { hostname: "news.acme.com" },
      },
      {
        method: "PATCH",
        path: "/api/v1/audiences/aud_1/authors/author_1",
        body: { photo_url: null },
      },
      {
        method: "GET",
        path: "/api/v1/newsletters/starting-points?kind=layouts&id=launch",
        body: null,
      },
      { method: "PATCH", path: "/api/v1/newsletters/nws_1", body: { author_id: null } },
      {
        method: "POST",
        path: "/api/v1/newsletters/nws_1/preview/images",
        body: { views: ["phone"] },
      },
    ]);
    expect(await fsPromises.readFile(join(dir, "nws_1-phone-2.jpg"), "utf8")).toBe("part 2");
    expect(stdout.text()).toContain(join(dir, "nws_1-phone-1.jpg"));
    expect(stdout.text().slice(before)).not.toContain(btoa("part 1"));
  } finally {
    await fsPromises.rm(dir, { recursive: true, force: true });
  }
});
