import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import { contentTypeForFilename } from "./content-type.js";
import type { Attachment } from "./types/message.js";

export { contentTypeForFilename } from "./content-type.js";

export type AttachmentFromPathOptions = {
  /** Defaults to the file's base name. */
  readonly filename?: string | undefined;
  /** Defaults to the type for the filename's extension, or `application/octet-stream`. */
  readonly contentType?: string | undefined;
};

/** Reads a file into an inline base64 attachment for `messages.send`. Node.js and Bun only. */
export async function attachmentFromPath(
  path: string,
  options: AttachmentFromPathOptions = {},
): Promise<Attachment> {
  const filename = options.filename ?? basename(path);
  const data = await readFile(path);
  return {
    filename,
    content: data.toString("base64"),
    content_type: options.contentType ?? contentTypeForFilename(filename),
  };
}
