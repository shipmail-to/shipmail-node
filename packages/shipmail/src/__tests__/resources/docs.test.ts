import { expect, test } from "bun:test";

import { ShipmailClient } from "../../client.js";
import type { DocsSearchResponse } from "../../types/docs.js";

test("searches docs with the query and limit and returns the typed list", async () => {
  const response: DocsSearchResponse = {
    object: "list",
    data: [
      {
        object: "docs_result",
        title: "Domains",
        heading: null,
        url: "https://shipmail.to/docs/api/domains",
        text: "Manage custom domains.",
      },
    ],
  };
  const calls: URL[] = [];
  const client = new ShipmailClient({
    apiKey: "sm_test_docs",
    baseUrl: "https://api.test.com/v1",
    maxRetries: 0,
    fetch: Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        expect(init?.method).toBe("GET");
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer sm_test_docs");
        calls.push(new URL(String(input)));
        return Response.json(response);
      },
      { preconnect: fetch.preconnect },
    ),
  });

  expect(await client.docs.search({ q: "DNS & domains", limit: 3 })).toEqual(response);
  expect(await client.docs.search({ q: "DNS & domains" })).toEqual(response);
  expect(calls.map((url) => url.pathname)).toEqual(["/v1/docs/search", "/v1/docs/search"]);
  expect(calls.map((url) => url.searchParams.get("q"))).toEqual(["DNS & domains", "DNS & domains"]);
  expect(calls.map((url) => url.searchParams.get("limit"))).toEqual(["3", null]);
});
