import { Page } from "../pagination.js";
import { ApiResource } from "../resource.js";
import type { Booking, ListBookingsParams } from "../types/booking.js";
import type { MethodOptions, PaginatedResponse } from "../types/common.js";

export class Bookings extends ApiResource {
  list(params?: ListBookingsParams, options?: MethodOptions): Promise<PaginatedResponse<Booking>> {
    return this.client.request<PaginatedResponse<Booking>>({
      method: "GET",
      path: "/bookings",
      query: { ...params },
      methodOptions: options,
    });
  }

  listAutoPaginating(params?: Omit<ListBookingsParams, "cursor">): Page<Booking> {
    return new Page<Booking>(this.client, "/bookings", { ...params });
  }
}
