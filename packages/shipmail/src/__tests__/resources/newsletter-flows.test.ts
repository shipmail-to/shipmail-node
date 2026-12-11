import { expect, test } from "bun:test";

import { ShipmailClient, WEBHOOK_EVENT_TYPES } from "../../index.js";
import type { NewsletterFlowGraph } from "../../types/newsletter-flow.js";

test("newsletterFlows sends every operation with the documented method, path and payload", async () => {
  const requests: {
    method: string;
    path: string;
    body: string | null;
    idempotency: string | null;
  }[] = [];
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      requests.push({
        method: request.method,
        path: url.pathname + url.search,
        body: request.body ? await request.text() : null,
        idempotency: request.headers.get("idempotency-key"),
      });
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (request.method === "POST" && url.pathname.endsWith("/runs")) {
        return Response.json({
          data: [
            { subscriber_id: "audmem_1", status: "started" },
            { subscriber_id: "audmem_2", status: "refused_by_key" },
          ],
        });
      }
      return Response.json({});
    },
    { preconnect: globalThis.fetch.preconnect },
  );
  const flows = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test/v1",
    fetch,
  }).newsletterFlows;

  const id = "nwsflow_1";
  const path = "/v1/newsletter-flows";
  const graph: NewsletterFlowGraph = {
    trigger: {
      kind: "link_clicked",
      newsletterId: null,
      href: { match: "prefix", value: "https://example.com/" },
    },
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
  const create = { audience_id: "aud_1", name: "Welcome", template: "empty" } as const;
  const publish = {
    revision: 2,
    email_updated_at: { nws_1: "2026-11-25T10:00:00.000Z" },
    move_runs: false,
  };
  const email = { subject: "Welcome", content_markdown: "Thanks for subscribing." };
  const start = { subscriber_ids: ["audmem_1", "audmem_2"] };

  await flows.list({ audience_id: "aud_1" });
  await flows.create(create);
  await flows.get(id);
  await flows.update(id, { status: "on" });
  expect(await flows.delete(id)).toBeUndefined();
  await flows.saveDraft(id, { revision: 1, graph }, { idempotencyKey: "draft_1" });
  await flows.publish(id, publish);
  await flows.resume(id);
  await flows.createEmail(id, email);
  await flows.updateEmail(id, "nws_1", { preview_text: null });
  await flows.stats(id, { version_id: "nwsflv_1" });
  await flows.listRuns(id, { state: "waiting", subscriber_id: "audmem_1", limit: 25 });
  expect(await flows.startRuns(id, start)).toEqual({
    data: [
      { subscriber_id: "audmem_1", status: "started" },
      { subscriber_id: "audmem_2", status: "refused_by_key" },
    ],
  });
  expect(await flows.stopRun(id, "nwsrun_1")).toBeUndefined();

  expect(
    requests.map(({ method, path, body, idempotency }) => [
      method,
      path,
      body === null ? null : JSON.parse(body),
      idempotency,
    ]),
  ).toEqual([
    ["GET", `${path}?audience_id=aud_1`, null, null],
    ["POST", path, create, null],
    ["GET", `${path}/${id}`, null, null],
    ["PATCH", `${path}/${id}`, { status: "on" }, null],
    ["DELETE", `${path}/${id}`, null, null],
    ["PUT", `${path}/${id}/draft`, { revision: 1, graph }, "draft_1"],
    ["POST", `${path}/${id}/publish`, publish, null],
    ["POST", `${path}/${id}/resume`, null, null],
    ["POST", `${path}/${id}/emails`, email, null],
    ["PATCH", `${path}/${id}/emails/nws_1`, { preview_text: null }, null],
    ["GET", `${path}/${id}/stats?version_id=nwsflv_1`, null, null],
    ["GET", `${path}/${id}/runs?state=waiting&subscriber_id=audmem_1&limit=25`, null, null],
    ["POST", `${path}/${id}/runs`, start, null],
    ["DELETE", `${path}/${id}/runs/nwsrun_1`, null, null],
  ]);
});

test("exports both newsletter flow webhook event types", () => {
  expect(WEBHOOK_EVENT_TYPES).toContain("newsletter_flow.run_finished");
  expect(WEBHOOK_EVENT_TYPES).toContain("newsletter_flow.run_stopped");
});
