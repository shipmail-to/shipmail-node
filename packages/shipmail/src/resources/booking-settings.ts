import { ApiResource } from "../resource.js";
import type { BookingSettings, UpdateBookingSettingsParams } from "../types/booking-settings.js";
import type { MethodOptions } from "../types/common.js";

export class BookingSettingsResource extends ApiResource {
  get(options?: MethodOptions): Promise<BookingSettings> {
    return this.client.request({
      method: "GET",
      path: "/booking-settings",
      methodOptions: options,
    });
  }

  update(params: UpdateBookingSettingsParams, options?: MethodOptions): Promise<BookingSettings> {
    return this.client.request({
      method: "PATCH",
      path: "/booking-settings",
      body: params,
      methodOptions: options,
    });
  }
}
