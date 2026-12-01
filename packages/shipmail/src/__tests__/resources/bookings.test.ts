import { expect, test } from "bun:test";

import { ShipmailClient } from "../../client.js";

test("lists bookings with explicit filters", async () => {
  const request: typeof fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input));
      expect(init?.method).toBe("GET");
      expect(url.pathname).toBe("/v1/bookings");
      expect(Object.fromEntries(url.searchParams)).toEqual({
        booking_page_id: "bkp_123",
        status: "confirmed",
        from: "2026-12-01T10:00:00Z",
        limit: "25",
      });
      return Response.json({
        data: [],
        pagination: { has_more: false, next_cursor: null, limit: 25 },
      });
    },
    { preconnect: fetch.preconnect },
  );
  const client = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    fetch: request,
  });
  const result = await client.bookings.list({
    booking_page_id: "bkp_123",
    status: "confirmed",
    from: "2026-12-01T10:00:00Z",
    limit: 25,
  });
  expect(result.data).toEqual([]);
});

test("uploads raw domain logo bytes and removes the logo", async () => {
  const logo = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const request: typeof fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      expect(new URL(String(input)).pathname).toBe("/v1/domains/domain%2Fexample/logo");
      if (init?.method === "DELETE") return new Response(null, { status: 204 });
      expect(init?.method).toBe("PUT");
      expect(new Headers(init?.headers).get("Content-Type")).toBe("image/png");
      expect(new Uint8Array(await new Response(init?.body).arrayBuffer())).toEqual(logo);
      return Response.json({ url: "https://cdn.test.com/logo.png" });
    },
    { preconnect: fetch.preconnect },
  );
  const client = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    fetch: request,
  });
  expect(await client.domains.uploadLogo("domain/example", logo, "image/png")).toEqual({
    url: "https://cdn.test.com/logo.png",
  });
  expect(await client.domains.removeLogo("domain/example")).toBeUndefined();
});
