import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, test } from "bun:test";

import { attachmentFromPath, contentTypeForFilename } from "../node.js";

const dir = await mkdtemp(join(tmpdir(), "shipmail-node-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("contentTypeForFilename", () => {
  test("maps known extensions case-insensitively", () => {
    expect(contentTypeForFilename("Invoice.PDF")).toBe("application/pdf");
    expect(contentTypeForFilename("photo.jpeg")).toBe("image/jpeg");
  });

  test("falls back to application/octet-stream", () => {
    expect(contentTypeForFilename("archive.unknown")).toBe("application/octet-stream");
    expect(contentTypeForFilename("README")).toBe("application/octet-stream");
    expect(contentTypeForFilename(".env")).toBe("application/octet-stream");
  });
});

describe("attachmentFromPath", () => {
  test("reads the file as base64 with its name and type", async () => {
    const path = join(dir, "notes.txt");
    await writeFile(path, "hello");
    expect(await attachmentFromPath(path)).toEqual({
      filename: "notes.txt",
      content: Buffer.from("hello").toString("base64"),
      content_type: "text/plain",
    });
  });

  test("uses the filename and content type given", async () => {
    const path = join(dir, "data.bin");
    await writeFile(path, new Uint8Array([0, 1, 2]));
    expect(
      await attachmentFromPath(path, { filename: "report.csv", contentType: "text/csv" }),
    ).toEqual({ filename: "report.csv", content: "AAEC", content_type: "text/csv" });
  });

  test("infers the type from the filename override", async () => {
    const path = join(dir, "upload");
    await writeFile(path, "x");
    const attachment = await attachmentFromPath(path, { filename: "scan.png" });
    expect(attachment.content_type).toBe("image/png");
  });
});
