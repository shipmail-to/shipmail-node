type BookingCornerStyle = "round" | "soft" | "square";

export type BookingSettingsValues = {
  readonly accent: string;
  readonly corners: BookingCornerStyle;
  readonly show_badge: boolean;
  readonly embed_allowed_sites: readonly string[];
};

/**
 * `saved` is what the organization stored. `effective` is what its booking pages apply: the saved
 * values on a paid plan or trial, else the defaults. A page whose mailbox domain has its own theme
 * shows that theme instead of the organization's.
 */
export type BookingSettings = {
  readonly object: "booking_settings";
  readonly entitled: boolean;
  readonly saved: BookingSettingsValues;
  readonly effective: BookingSettingsValues;
};

export type UpdateBookingSettingsParams = {
  [Key in keyof BookingSettingsValues]?: BookingSettingsValues[Key] | undefined;
};
