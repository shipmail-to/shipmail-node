import { describe, expect, test } from "bun:test";

import { ShipmailClient } from "../../client.js";
import type { BookingPage } from "../../types/booking-page.js";
import type { PaginatedResponse } from "../../types/common.js";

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

const mockPage: BookingPage = {
  object: "booking_page",
  id: "bkp_1",
  mailbox: "orders@papertrail-studio.test",
  slug: "intro",
  url: "https://shipmail.to/book/acme/intro",
  name: "Intro call",
  description: null,
  duration_minutes: 30,
  availability_days: [1, 2, 3, 4, 5],
  window_start_minutes: 540,
  window_end_minutes: 1020,
  timezone: "America/New_York",
  lock_timezone: false,
  buffer_minutes: 0,
  minimum_notice_minutes: 0,
  max_advance_days: 30,
  zoom_cloud_recording: true,
  zoom_meeting_summary: false,
  last_bookable_date: "2027-01-05",
  redirect_url: "https://example.com/thanks",
  conferencing_provider: "zoom",
  active: true,
  additional_attendees: [],
  notify_host: true,
  require_email_verification: false,
  questions: [{ id: "q_company", label: "Company", type: "text", required: false }],
  duration_options: [],
  weekly_hours: [1, 2, 3, 4, 5].map((day) => ({ day, start_minutes: 540, end_minutes: 1020 })),
  date_overrides: [],
  max_bookings_per_day: null,
  max_bookings_per_week: null,
  reminder_minutes_before: null,
  reminders_minutes_before: [],
  follow_up_minutes_after: null,
  follow_up_message: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("BookingPages", () => {
  test("create sends POST /booking-pages with body", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe("/v1/booking-pages");
      expect(JSON.parse(init?.body as string)).toMatchObject({
        slug: "intro",
        conferencing_provider: "google_meet",
        lock_timezone: true,
        notify_host: false,
        questions: [{ label: "Company", type: "text" }],
      });
      return Response.json(mockPage);
    });

    const page = await client.bookingPages.create({
      name: "Intro call",
      mailbox: "orders@papertrail-studio.test",
      slug: "intro",
      duration_minutes: 30,
      availability_days: [1, 2, 3, 4, 5],
      window_start_minutes: 540,
      window_end_minutes: 1020,
      timezone: "America/New_York",
      lock_timezone: true,
      conferencing_provider: "google_meet",
      notify_host: false,
      questions: [{ label: "Company", type: "text" }],
    });
    expect(page.id).toBe("bkp_1");
    expect(page.conferencing_provider).toBe("zoom");
    expect(page.notify_host).toBe(true);
    expect(page.questions[0]?.id).toBe("q_company");
  });

  test("duplicate posts an empty object to keep all settings", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("POST");
      expect(new URL(String(input)).pathname).toBe("/v1/booking-pages/bkp_1/duplicate");
      expect(JSON.parse(init?.body as string)).toEqual({});
      return Response.json({ ...mockPage, active: false });
    });
    expect(await client.bookingPages.duplicate("bkp_1")).toMatchObject({
      active: false,
      redirect_url: mockPage.redirect_url,
      zoom_cloud_recording: true,
      zoom_meeting_summary: false,
      last_bookable_date: mockPage.last_bookable_date,
    });
  });

  test("list sends GET /booking-pages", async () => {
    const response: PaginatedResponse<BookingPage> = {
      data: [mockPage],
      pagination: { next_cursor: null, has_more: false },
    };
    const client = createClient((input, init) => {
      expect(init?.method).toBe("GET");
      expect(new URL(String(input)).pathname).toBe("/v1/booking-pages");
      return Response.json(response);
    });
    const result = await client.bookingPages.list();
    expect(result.data[0]?.id).toBe("bkp_1");
  });

  test("update sends PATCH /booking-pages/:id", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("PATCH");
      expect(new URL(String(input)).pathname).toBe("/v1/booking-pages/bkp_1");
      expect(JSON.parse(init?.body as string)).toEqual({ conferencing_provider: null });
      return Response.json({ ...mockPage, conferencing_provider: null });
    });
    const page = await client.bookingPages.update("bkp_1", { conferencing_provider: null });
    expect(page.conferencing_provider).toBeNull();
  });

  test("updates both Zoom options including false", async () => {
    const options = { zoom_cloud_recording: false, zoom_meeting_summary: true };
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual(options);
      return Response.json({ ...mockPage, ...options });
    });
    expect(await client.bookingPages.update("bkp_1", options)).toMatchObject(options);
  });

  test("update sends the whole questions list", async () => {
    const questions = [
      { id: "q_company", label: "Company", type: "text", required: true },
      { label: "Phone", type: "phone" },
    ] as const;
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual({
        notify_host: false,
        require_email_verification: true,
        questions,
      });
      return Response.json({ ...mockPage, notify_host: false, require_email_verification: true });
    });
    const page = await client.bookingPages.update("bkp_1", {
      notify_host: false,
      require_email_verification: true,
      questions,
    });
    expect(page.notify_host).toBe(false);
    expect(page.require_email_verification).toBe(true);
  });

  test("create sends lengths, weekly hours, overrides, limits and emails", async () => {
    const params = {
      name: "Consult",
      mailbox: "orders@papertrail-studio.test",
      slug: "consult",
      duration_minutes: 30,
      duration_options: [15, 30, 60],
      timezone: "Europe/Lisbon",
      weekly_hours: [
        { day: 1, start_minutes: 540, end_minutes: 720 },
        { day: 1, start_minutes: 780, end_minutes: 1020 },
      ],
      date_overrides: [{ start_date: "2026-12-24", end_date: "2026-12-26", intervals: [] }],
      max_bookings_per_day: 4,
      max_bookings_per_week: 12,
      reminder_minutes_before: 1440,
      follow_up_minutes_after: 60,
      follow_up_message: "Thanks for your time.",
    } as const;
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual(params);
      return Response.json({
        ...mockPage,
        ...params,
        availability_days: [1],
        window_start_minutes: 540,
        window_end_minutes: 1020,
      });
    });
    const page = await client.bookingPages.create(params);
    expect(page.duration_options).toEqual([15, 30, 60]);
    expect(page.weekly_hours).toHaveLength(2);
    expect(page.reminder_minutes_before).toBe(1440);
  });

  test("update can turn the limits and emails off", async () => {
    const params = {
      weekly_hours: null,
      max_bookings_per_day: null,
      reminder_minutes_before: null,
      follow_up_minutes_after: null,
      follow_up_message: null,
    } as const;
    const client = createClient((_input, init) => {
      expect(JSON.parse(init?.body as string)).toEqual(params);
      return Response.json(mockPage);
    });
    const page = await client.bookingPages.update("bkp_1", params);
    expect(page.max_bookings_per_day).toBeNull();
  });

  test("slots sends the duration", async () => {
    const client = createClient((input) => {
      expect(new URL(String(input)).searchParams.get("duration")).toBe("60");
      return Response.json({
        object: "booking_page_slots",
        booking_page_id: "bkp_1",
        timezone: "Europe/Lisbon",
        duration_minutes: 60,
        from: "2026-11-09T00:00:00.000Z",
        to: "2026-11-16T00:00:00.000Z",
        slots: [{ start: "2026-11-09T09:00:00.000Z", end: "2026-11-09T10:00:00.000Z" }],
      });
    });
    const result = await client.bookingPages.slots("bkp_1", { duration: 60 });
    expect(result.duration_minutes).toBe(60);
  });

  test("slots sends GET /booking-pages/:id/slots with the window", async () => {
    const client = createClient((input, init) => {
      const url = new URL(String(input));
      expect(init?.method).toBe("GET");
      expect(url.pathname).toBe("/v1/booking-pages/bkp_1/slots");
      expect(url.searchParams.get("from")).toBe("2026-11-09T00:00:00Z");
      expect(url.searchParams.get("to")).toBe("2026-11-16T00:00:00Z");
      expect(url.searchParams.has("duration")).toBe(false);
      return Response.json({
        object: "booking_page_slots",
        booking_page_id: "bkp_1",
        timezone: "Europe/Lisbon",
        duration_minutes: 30,
        from: "2026-11-09T00:00:00.000Z",
        to: "2026-11-16T00:00:00.000Z",
        slots: [{ start: "2026-11-09T09:00:00.000Z", end: "2026-11-09T09:30:00.000Z" }],
      });
    });
    const result = await client.bookingPages.slots("bkp_1", {
      from: "2026-11-09T00:00:00Z",
      to: "2026-11-16T00:00:00Z",
    });
    expect(result.timezone).toBe("Europe/Lisbon");
    expect(result.slots[0]?.end).toBe("2026-11-09T09:30:00.000Z");
  });

  test("delete sends DELETE /booking-pages/:id and returns void", async () => {
    const client = createClient((input, init) => {
      expect(init?.method).toBe("DELETE");
      expect(new URL(String(input)).pathname).toBe("/v1/booking-pages/bkp_1");
      return new Response(null, { status: 204 });
    });
    expect(await client.bookingPages.delete("bkp_1")).toBeUndefined();
  });
});
