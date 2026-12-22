import type { PaginationParams } from "./common.js";

export type BookingStatus = "confirmed" | "cancelled";

export type BookingAnswer = {
  readonly question_id: string;
  readonly label: string;
  readonly value: string;
};

export type Booking = {
  readonly id: string;
  readonly booking_page_id: string;
  readonly mailbox_address: string;
  readonly status: BookingStatus;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly booker: { readonly name: string; readonly address: string };
  readonly booker_time_zone: string | null;
  readonly metadata: Readonly<Record<string, string>>;
  /** Null for historical bookings whose answers are unavailable. */
  readonly answers: readonly BookingAnswer[] | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export type ListBookingsParams = PaginationParams & {
  readonly booking_page_id?: string | undefined;
  readonly status?: BookingStatus | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
};
