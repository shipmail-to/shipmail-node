import type { PaginationParams } from "./common.js";

export const CONFERENCING_PROVIDER_IDS = ["zoom", "google_meet"] as const;
export type ConferencingProviderId = (typeof CONFERENCING_PROVIDER_IDS)[number];

export const BOOKING_PAGE_QUESTION_TYPES = ["text", "long_text", "phone"] as const;
export type BookingPageQuestionType = (typeof BOOKING_PAGE_QUESTION_TYPES)[number];

/** A question the public page asks visitors after their name and email. */
export type BookingPageQuestion = {
  readonly id: string;
  readonly label: string;
  readonly type: BookingPageQuestionType;
  readonly required: boolean;
};

/**
 * A question to save on a page. Leave out `id` for a new question and the server gives it one;
 * keep an existing question's `id` to keep it. `required` defaults to false.
 */
export type BookingPageQuestionInput = {
  readonly id?: string | undefined;
  readonly label: string;
  readonly type: BookingPageQuestionType;
  readonly required?: boolean | undefined;
};

/** Minutes after midnight in the page's time zone. `end_minutes` is after `start_minutes`. */
export type BookingPageTimeInterval = {
  readonly start_minutes: number;
  readonly end_minutes: number;
};

/** One open interval on a weekday. `day` is 0 (Sunday) to 6 (Saturday). At most 4 per day. */
export type BookingPageWeeklyInterval = BookingPageTimeInterval & {
  readonly day: number;
};

/**
 * Different hours for a date range, in the page's time zone. Empty `intervals` means unavailable
 * on those dates; otherwise they replace that day's weekly hours.
 */
export type BookingPageDateOverride = {
  readonly start_date: string;
  readonly end_date: string;
  readonly intervals: readonly BookingPageTimeInterval[];
};

export const BOOKING_PAGE_REMINDER_MINUTES = [15, 60, 120, 1440, 2880] as const;
export type BookingPageReminderMinutes = (typeof BOOKING_PAGE_REMINDER_MINUTES)[number];

export const BOOKING_PAGE_FOLLOW_UP_MINUTES = [60, 1440] as const;
export type BookingPageFollowUpMinutes = (typeof BOOKING_PAGE_FOLLOW_UP_MINUTES)[number];

/** The scheduling and email fields shared by the page and its create and update params. */
type BookingPageSchedulingInput = {
  /** Enable Zoom cloud recording for future meetings on this page. */
  readonly zoom_cloud_recording?: boolean | undefined;
  /** Ask Zoom AI Companion to start a meeting summary. */
  readonly zoom_meeting_summary?: boolean | undefined;
  /** Inclusive YYYY-MM-DD in the page time zone. Null removes the fixed end date. */
  readonly last_bookable_date?: string | null | undefined;
  /** HTTPS destination after booking. Null selects the default confirmation. */
  readonly redirect_url?: string | null | undefined;
  /** Extra lengths a visitor can choose, 5 to 480 minutes, at most 6. `duration_minutes` must be one of them. */
  readonly duration_options?: readonly number[] | undefined;
  /** Wins over `availability_days` and the window fields, which the server derives from it. */
  readonly weekly_hours?: readonly BookingPageWeeklyInterval[] | null | undefined;
  /** At most 100, non-overlapping. */
  readonly date_overrides?: readonly BookingPageDateOverride[] | undefined;
  /** 1 to 100, or null for no cap. Counted in the page's time zone. */
  readonly max_bookings_per_day?: number | null | undefined;
  /** 1 to 100, or null for no cap. The week starts on Monday. */
  readonly max_bookings_per_week?: number | null | undefined;
  /** Email the person who booked this long before the start. Null turns it off. */
  readonly reminder_minutes_before?:
    | BookingPageReminderMinutes
    | readonly number[]
    | null
    | undefined;
  /** Email the person who booked this long after the end. Null turns it off. */
  readonly follow_up_minutes_after?: BookingPageFollowUpMinutes | null | undefined;
  /** Up to 2000 characters. Required when `follow_up_minutes_after` is set. */
  readonly follow_up_message?: string | null | undefined;
};

export type BookingPage = {
  readonly object: "booking_page";
  readonly id: string;
  readonly mailbox: string;
  readonly slug: string;
  readonly url: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly duration_minutes: number;
  readonly availability_days: readonly number[];
  readonly window_start_minutes: number;
  readonly window_end_minutes: number;
  readonly timezone: string;
  readonly lock_timezone: boolean;
  readonly buffer_minutes: number;
  readonly minimum_notice_minutes: number;
  readonly max_advance_days: number;
  readonly zoom_cloud_recording: boolean;
  readonly zoom_meeting_summary: boolean;
  readonly last_bookable_date: string | null;
  readonly redirect_url: string | null;
  readonly conferencing_provider: ConferencingProviderId | null;
  readonly active: boolean;
  /** Email the page's mailbox when a visitor books, reschedules or cancels. */
  readonly notify_host: boolean;
  readonly additional_attendees: readonly string[];
  /** Visitors enter a code sent to their email before the booking is made. */
  readonly require_email_verification: boolean;
  readonly questions: readonly BookingPageQuestion[];
  /** Extra lengths a visitor can choose, ascending. Empty when the page offers one length. */
  readonly duration_options: readonly number[];
  /** The effective weekly hours, derived from the legacy fields for pages that never set them. */
  readonly weekly_hours: readonly BookingPageWeeklyInterval[];
  readonly date_overrides: readonly BookingPageDateOverride[];
  readonly max_bookings_per_day: number | null;
  readonly max_bookings_per_week: number | null;
  /** Returns the largest preset at or below the first offset, with a minimum of 15 minutes. Null when reminders are off. */
  readonly reminder_minutes_before: BookingPageReminderMinutes | null;
  readonly reminders_minutes_before: readonly number[];
  readonly follow_up_minutes_after: BookingPageFollowUpMinutes | null;
  readonly follow_up_message: string | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export type ListBookingPagesParams = PaginationParams;

/**
 * Give either `weekly_hours` or `availability_days` with `window_start_minutes` and
 * `window_end_minutes`. `duration_minutes` is the default length.
 */
export type CreateBookingPageParams = BookingPageSchedulingInput & {
  readonly name: string;
  readonly mailbox: string;
  readonly slug: string;
  readonly duration_minutes: number;
  readonly availability_days?: readonly number[] | undefined;
  readonly window_start_minutes?: number | undefined;
  readonly window_end_minutes?: number | undefined;
  readonly timezone: string;
  readonly lock_timezone?: boolean | undefined;
  readonly description?: string | null | undefined;
  readonly buffer_minutes?: number | undefined;
  readonly minimum_notice_minutes?: number | undefined;
  readonly max_advance_days?: number | undefined;
  readonly conferencing_provider?: ConferencingProviderId | null | undefined;
  readonly active?: boolean | undefined;
  /** Defaults to true. */
  readonly notify_host?: boolean | undefined;
  /** Up to 10 addresses for new bookings. An empty list clears them. */
  readonly additional_attendees?: readonly string[] | undefined;
  /** Defaults to false. */
  readonly require_email_verification?: boolean | undefined;
  /** At most 10. Defaults to none. */
  readonly questions?: readonly BookingPageQuestionInput[] | undefined;
};

export type DuplicateBookingPageParams = Pick<
  UpdateBookingPageParams,
  | "name"
  | "slug"
  | "last_bookable_date"
  | "redirect_url"
  | "zoom_cloud_recording"
  | "zoom_meeting_summary"
>;

export type UpdateBookingPageParams = BookingPageSchedulingInput & {
  readonly name?: string | undefined;
  readonly mailbox?: string | undefined;
  readonly slug?: string | undefined;
  readonly duration_minutes?: number | undefined;
  readonly availability_days?: readonly number[] | undefined;
  readonly window_start_minutes?: number | undefined;
  readonly window_end_minutes?: number | undefined;
  readonly timezone?: string | undefined;
  readonly lock_timezone?: boolean | undefined;
  readonly description?: string | null | undefined;
  readonly buffer_minutes?: number | undefined;
  readonly minimum_notice_minutes?: number | undefined;
  readonly max_advance_days?: number | undefined;
  readonly conferencing_provider?: ConferencingProviderId | null | undefined;
  readonly active?: boolean | undefined;
  readonly notify_host?: boolean | undefined;
  /** Up to 10 addresses for new bookings. An empty list clears them. */
  readonly additional_attendees?: readonly string[] | undefined;
  readonly require_email_verification?: boolean | undefined;
  /** Replaces the whole list. Keep a question's `id` to keep it. */
  readonly questions?: readonly BookingPageQuestionInput[] | undefined;
};

export type BookingPageSlot = {
  readonly start: string;
  readonly end: string;
};

export type BookingPageSlots = {
  readonly object: "booking_page_slots";
  readonly booking_page_id: string;
  readonly timezone: string;
  readonly duration_minutes: number;
  readonly from: string;
  readonly to: string;
  readonly slots: readonly BookingPageSlot[];
};

export type GetBookingPageSlotsParams = {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  /** A length the page offers, in minutes. Defaults to `duration_minutes`. */
  readonly duration?: number | undefined;
};
