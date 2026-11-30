import { expect, test } from "bun:test";

import { ShipmailClient } from "../../client.js";

test("reads and partially updates booking settings", async () => {
  const requests: { url: string; init?: RequestInit | undefined }[] = [];
  const values = { accent: "ink", corners: "round", show_badge: false, embed_allowed_sites: [] };
  const settings = { object: "booking_settings", entitled: true, saved: values, effective: values };
  const client = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    fetch: Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        requests.push({ url: String(input), init });
        return Response.json(settings);
      },
      { preconnect: fetch.preconnect },
    ),
  });
  expect(await client.bookingSettings.get()).toEqual(settings);
  expect(await client.bookingSettings.update({ show_badge: false })).toEqual(settings);
  expect(requests.map(({ url, init }) => [url, init?.method, init?.body])).toEqual([
    ["https://api.test.com/v1/booking-settings", "GET", null],
    ["https://api.test.com/v1/booking-settings", "PATCH", '{"show_badge":false}'],
  ]);
});
