import type { SendMessageParams } from "shipmail";

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isSendMessageParams(value: unknown): value is SendMessageParams {
  return (
    isJsonObject(value) &&
    Array.isArray(value["to"]) &&
    (typeof value["subject"] === "string" || isJsonObject(value["template"]))
  );
}

export function isMessageMetadata(
  value: unknown,
): value is NonNullable<SendMessageParams["metadata"]> {
  return (
    isJsonObject(value) &&
    Object.values(value).every(
      (item) =>
        item === null ||
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean",
    )
  );
}

export function isVerificationCode(
  value: unknown,
): value is NonNullable<SendMessageParams["verification_code"]> {
  return (
    isJsonObject(value) && typeof value["code"] === "string" && typeof value["origin"] === "string"
  );
}
