import type { PaginationParams } from "./common.js";

export type CalendarEventStatus = "confirmed" | "tentative" | "cancelled";
export type CalendarFreeBusyStatus = "free" | "busy";
export type CalendarEventPrivacy = "public" | "private" | "secret";
export type CalendarInvitationLanguage = "en" | "fr" | "es";
export type RecurrenceFrequency =
  | "yearly"
  | "monthly"
  | "weekly"
  | "daily"
  | "hourly"
  | "minutely"
  | "secondly";
export type Weekday = "mo" | "tu" | "we" | "th" | "fr" | "sa" | "su";

export type RecurrenceNDay = {
  readonly day: Weekday;
  readonly nth_of_period?: number | undefined;
};

/**
 * A create, or an update that changes start, duration or recurrence, is refused
 * with 422 when one occurrence lasts longer than the time until the next one, or
 * when until is before start.
 */
export type Recurrence = {
  readonly frequency: RecurrenceFrequency;
  readonly interval?: number | undefined;
  readonly count?: number | undefined;
  readonly until?: string | undefined;
  readonly by_day?: readonly RecurrenceNDay[] | undefined;
};

export type Reminder = {
  readonly minutes_before: number;
};

export type CalendarAttendeeInput = {
  readonly email: string;
  readonly name?: string | undefined;
};

export type CalendarPerson = {
  readonly email: string;
  readonly name: string | null;
};

export type CalendarAttendee = CalendarPerson & {
  readonly status: "needs-action" | "accepted" | "declined" | "tentative";
};

export type CalendarInvitationSkipReason = "send_invitations_false" | "send_guest_updates_false";

/**
 * `unknown` means the submission may have reached the mail server; retry the same operation key.
 */
export type CalendarInvitationOutcome = {
  readonly recipient: string;
  readonly status: "sent" | "failed" | "unknown";
};

/** An attendee who was not emailed because the request turned invitations or updates off. */
export type CalendarInvitationSkip = {
  readonly recipient: string;
  readonly reason: CalendarInvitationSkipReason;
};

export type CalendarEvent = {
  readonly object: "calendar_event";
  readonly id: string;
  /** Content revision used as expected_revision for safe updates. */
  readonly revision: string;
  readonly mailbox: string;
  readonly calendar_id: string | null;
  readonly uid: string | null;
  readonly title: string | null;
  /** The language guests get: the one saved on the event, else the mailbox owner's. */
  readonly invitation_language: CalendarInvitationLanguage;
  readonly description: string | null;
  readonly location: string | null;
  readonly video_url: string | null;
  readonly all_day: boolean;
  readonly start: string;
  readonly end: string;
  readonly timezone: string | null;
  readonly duration: string | null;
  readonly status: CalendarEventStatus | null;
  readonly free_busy_status: CalendarFreeBusyStatus | null;
  readonly privacy: CalendarEventPrivacy | null;
  readonly color: string | null;
  readonly recurrence: Recurrence | null;
  readonly recurrence_id: string | null;
  readonly reminders: readonly Reminder[];
  readonly organizer: CalendarPerson | null;
  readonly attendees: readonly CalendarAttendee[];
  readonly created_at: string | null;
  readonly updated_at: string | null;
  /**
   * True for an event of a subscribed calendar (an `xevt_` id), which cannot be changed or
   * deleted. Its title is null unless the calendar shows titles.
   */
  readonly read_only: boolean;
};

export type CalendarKind = "mailbox" | "subscription";

/** One of the mailbox's own calendars. */
export type MailboxCalendar = {
  readonly object: "calendar";
  readonly id: string;
  readonly kind: "mailbox";
  readonly mailbox: string;
  readonly name: string;
  readonly color: string | null;
  readonly is_default: boolean;
  readonly read_only: boolean;
};

/**
 * A calendar the mailbox owner subscribed to by address, listed only for a credential acting for
 * that owner. Read-only; its address is never returned.
 */
export type SubscribedCalendar = {
  readonly object: "calendar";
  /** An `xcal_` id. Pass it as `calendar_id` to list its events. */
  readonly id: string;
  readonly kind: "subscription";
  readonly mailbox: string;
  readonly name: string;
  readonly color: string | null;
  readonly is_default: false;
  readonly read_only: true;
  readonly blocks_time: boolean;
  readonly shows_titles: boolean;
  readonly status: "pending" | "active";
  readonly events_ready: boolean;
  readonly last_synced_at: string | null;
  readonly sync_failing: boolean;
};

export type CalendarSummary = MailboxCalendar | SubscribedCalendar;

export type ListCalendarsParams = {
  readonly mailbox: string;
};

export type CalendarList = {
  readonly data: readonly CalendarSummary[];
};

export type CalendarEventMutationResult = CalendarEvent & {
  readonly invitation_outcomes: readonly CalendarInvitationOutcome[];
  /** Attendees who were not emailed because the request turned sending off. Never retried. */
  readonly invitation_skipped: readonly CalendarInvitationSkip[];
  /** Compatibility list containing failed and unknown recipients. Skipped ones are not listed. */
  readonly invitation_failures: readonly string[];
};

export type ListCalendarEventsParams = PaginationParams & {
  readonly mailbox: string;
  readonly from: string;
  readonly to: string;
  readonly expand?: boolean | undefined;
  /**
   * One of the mailbox's own calendars, or a subscribed calendar's `xcal_` id. A subscribed
   * calendar lists single occurrences only and cannot be searched with `q`.
   */
  readonly calendar_id?: string | undefined;
  /**
   * Search text, 1 to 200 characters after trimming. Matches title, description, location and
   * attendee names and addresses, ignoring case and accents. Every word must match the start of a
   * word. A new or edited event can take a few minutes to become searchable.
   */
  readonly q?: string | undefined;
};

export type GetCalendarEventParams = {
  readonly mailbox: string;
};

export type DeleteCalendarEventParams = {
  readonly mailbox: string;
};

export type CreateCalendarEventParams = {
  readonly mailbox: string;
  /** Stable retry identity for this exact create payload. */
  readonly operation_key?: string | undefined;
  /** Whether attendees should receive invitations. Defaults to true. */
  readonly send_invitations?: boolean | undefined;
  readonly calendar_id?: string | undefined;
  readonly title: string;
  readonly invitation_language?: CalendarInvitationLanguage | undefined;
  readonly start: string;
  readonly description?: string | undefined;
  /**
   * IANA zone for `start`. A timed event without one uses the calendar time zone of the person
   * behind the credential, then the organization's `default_timezone`, then Etc/UTC.
   */
  readonly timezone?: string | undefined;
  readonly duration?: string | undefined;
  readonly all_day?: boolean | undefined;
  readonly location?: string | undefined;
  /** Requires operation_key. Omit video_url when requesting a new meeting. */
  readonly conferencing_provider?: "google_meet" | undefined;
  readonly video_url?: string | undefined;
  readonly color?: string | undefined;
  readonly status?: CalendarEventStatus | undefined;
  readonly free_busy_status?: CalendarFreeBusyStatus | undefined;
  readonly privacy?: CalendarEventPrivacy | undefined;
  readonly recurrence?: Recurrence | undefined;
  readonly reminders?: readonly Reminder[] | undefined;
  readonly attendees?: readonly CalendarAttendeeInput[] | undefined;
};

export type UpdateCalendarEventParams = {
  readonly mailbox: string;
  /** Stable retry identity for this exact update payload. */
  readonly operation_key?: string | undefined;
  /** Revision originally read by the editor; rejects stale guest-visible writes. */
  readonly expected_revision?: string | undefined;
  /** Whether attendees should receive scheduling updates. Defaults to true. */
  readonly send_guest_updates?: boolean | undefined;
  readonly title?: string | undefined;
  readonly invitation_language?: CalendarInvitationLanguage | undefined;
  readonly description?: string | null | undefined;
  readonly start?: string | undefined;
  readonly timezone?: string | null | undefined;
  readonly duration?: string | undefined;
  readonly all_day?: boolean | undefined;
  readonly location?: string | null | undefined;
  readonly video_url?: string | null | undefined;
  readonly color?: string | undefined;
  readonly status?: CalendarEventStatus | undefined;
  readonly free_busy_status?: CalendarFreeBusyStatus | undefined;
  readonly privacy?: CalendarEventPrivacy | undefined;
  readonly recurrence?: Recurrence | null | undefined;
  readonly reminders?: readonly Reminder[] | null | undefined;
  readonly attendees?: readonly CalendarAttendeeInput[] | undefined;
};

export type CalendarAvailabilitySlot = {
  readonly start: string;
  readonly end: string;
};

export type CalendarAvailability = {
  readonly object: "calendar_availability";
  readonly mailbox: string;
  readonly from: string;
  readonly to: string;
  readonly duration_minutes: number;
  /** The zone used, whether requested or resolved from the defaults. */
  readonly timezone: string;
  readonly slots: readonly CalendarAvailabilitySlot[];
};

export type CalendarAvailabilityParams = {
  readonly mailbox: string;
  readonly from: string;
  readonly to: string;
  readonly duration?: number | undefined;
  readonly interval?: number | undefined;
  /**
   * IANA zone for the working window. Defaults to the calendar time zone of the person behind the
   * credential, then the organization's `default_timezone`, then Etc/UTC.
   */
  readonly timezone?: string | undefined;
  readonly days?: readonly number[] | undefined;
  readonly window_start?: number | undefined;
  readonly window_end?: number | undefined;
  readonly buffer?: number | undefined;
  readonly minimum_notice?: number | undefined;
};
