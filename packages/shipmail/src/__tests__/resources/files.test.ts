import { createHash } from "node:crypto";

import { expect, jest, test } from "bun:test";

import { isApiKeyScope, ShipmailClient } from "../../index.js";

type Sent = { readonly url: string; readonly init: RequestInit | undefined };

function clientAnswering(answer: (url: string, init: RequestInit | undefined) => Response): {
  readonly client: ShipmailClient;
  readonly sent: Sent[];
} {
  const sent: Sent[] = [];
  const client = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    maxRetries: 0,
    fetch: Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        sent.push({ url: String(input), init });
        return answer(String(input), init);
      },
      { preconnect: fetch.preconnect },
    ),
  });
  return { client, sent };
}

function authorization(init: RequestInit | undefined): string | null {
  return new Headers(init?.headers).get("authorization");
}

const item = {
  object: "file_item",
  id: "dri_upload000001",
  status: "ready",
  kind: "file",
  name: "a.txt",
  size_bytes: 10,
  content_type: "text/plain",
  parent_id: null,
  child_count: null,
  created_at: "2026-12-07T10:00:00.000Z",
  updated_at: "2026-12-07T10:00:00.000Z",
  trashed_at: null,
  updated_by: null,
} as const;

test("the public client exposes both Files scopes and keeps the folder across pages", async () => {
  expect(isApiKeyScope("files:read")).toBe(true);
  expect(isApiKeyScope("files:write")).toBe(true);
  const { client, sent } = clientAnswering((url) => {
    const first = !new URL(url).searchParams.has("cursor");
    return Response.json({
      data: [{ ...item, name: first ? "first.txt" : "second.txt" }],
      pagination: { next_cursor: first ? "next" : null, has_more: first, limit: 1 },
    });
  });
  const names = [];
  for await (const file of client.files.listAutoPaginating({
    folder_id: "dri_folder000001",
    limit: 1,
  })) {
    names.push(file.name);
  }
  expect(names).toEqual(["first.txt", "second.txt"]);
  expect(sent.map(({ url }) => new URL(url).searchParams.get("folder_id"))).toEqual([
    "dri_folder000001",
    "dri_folder000001",
  ]);
});

test("lists, reads, creates, updates and trashes Team items", async () => {
  const { client, sent } = clientAnswering(() =>
    Response.json({ data: [], pagination: { next_cursor: null, has_more: false, limit: 10 } }),
  );
  await client.files.list({ folder_id: "dri_folder000001", limit: 10 });
  await client.files.get("dri_file0000001");
  await client.files.createFolder({ name: "Q1", parent_id: null });
  await client.files.update("dri_file0000001", { name: "Plan.pdf", parent_id: "dri_folder000001" });
  await client.files.trash("dri_file0000001");
  expect(sent.map(({ url, init }) => [init?.method, url, init?.body])).toEqual([
    ["GET", "https://api.test.com/v1/files?folder_id=dri_folder000001&limit=10", null],
    ["GET", "https://api.test.com/v1/files/dri_file0000001", null],
    ["POST", "https://api.test.com/v1/files/folders", '{"name":"Q1","parent_id":null}'],
    [
      "PATCH",
      "https://api.test.com/v1/files/dri_file0000001",
      '{"name":"Plan.pdf","parent_id":"dri_folder000001"}',
    ],
    ["DELETE", "https://api.test.com/v1/files/dri_file0000001", null],
  ]);
});

test("downloads through the signed URL without the API key", async () => {
  const { client, sent } = clientAnswering((url) =>
    url.startsWith("https://storage.test")
      ? new Response("hello")
      : Response.json({
          object: "file_download",
          url: "https://storage.test/object?sig=1",
          expires_at: "2026-12-07T10:05:00.000Z",
        }),
  );
  const bytes = await client.files.download("dri_file0000001");
  expect(new TextDecoder().decode(bytes)).toBe("hello");
  expect(new Headers(sent[0]?.init?.headers).get("accept")).toBe("application/json");
  expect(sent[1]?.url).toBe("https://storage.test/object?sig=1");
  expect(authorization(sent[1]?.init)).toBeNull();
});

test("uploads each part with its MD5, then completes", async () => {
  const data = new TextEncoder().encode("abcdefghij");
  const { client, sent } = clientAnswering((url, init) => {
    if (url.startsWith("https://storage.test")) return new Response(null, { status: 200 });
    if (url.endsWith("/files/uploads")) {
      return Response.json(
        {
          object: "file_upload",
          id: "dri_upload000001",
          item: { ...item, status: "pending" },
          part_size_bytes: 4,
          part_count: 3,
          expires_at: "2026-12-07T16:00:00.000Z",
        },
        { status: 201 },
      );
    }
    if (url.endsWith("/parts")) {
      const body = JSON.parse(String(init?.body)) as { part_number: number; content_md5: string };
      return Response.json({
        object: "file_upload_part",
        part_number: body.part_number,
        method: "PUT",
        url: `https://storage.test/part/${body.part_number}`,
        size_bytes: 4,
        headers: { "Content-MD5": body.content_md5 },
      });
    }
    return Response.json(item);
  });
  expect(await client.files.upload({ name: "a.txt", data, content_type: "text/plain" })).toEqual(
    item,
  );
  // A replayed start would return an upload that a failed attempt already cancelled.
  expect(sent.map(({ init }) => new Headers(init?.headers).get("idempotency-key"))).toEqual(
    Array.from({ length: 8 }, () => null),
  );
  expect(sent[0]?.init?.body).toBe('{"name":"a.txt","size_bytes":10,"content_type":"text/plain"}');
  const parts = sent.filter(({ url }) => url.endsWith("/parts"));
  expect(parts.map(({ init }) => JSON.parse(String(init?.body)))).toEqual(
    ["abcd", "efgh", "ij"].map((chunk, index) => ({
      part_number: index + 1,
      content_md5: createHash("md5").update(chunk).digest("base64"),
    })),
  );
  const puts = sent.filter(({ url }) => url.startsWith("https://storage.test"));
  expect(puts.map(({ init }) => init?.method)).toEqual(["PUT", "PUT", "PUT"]);
  expect(puts.every(({ init }) => authorization(init) === null)).toBe(true);
  expect(await new Response(puts[2]?.init?.body).text()).toBe("ij");
  expect(sent.at(-1)?.url).toBe("https://api.test.com/v1/files/uploads/dri_upload000001/complete");
});

test("an upload sends no Idempotency-Key from the options or the default headers", async () => {
  const sent: Sent[] = [];
  const client = new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    maxRetries: 0,
    defaultHeaders: { "Idempotency-Key": "default-key" },
    fetch: Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        sent.push({ url: String(input), init });
        const url = String(input);
        if (url.startsWith("https://storage.test")) return new Response(null, { status: 200 });
        if (url.endsWith("/files/uploads")) {
          return Response.json({
            object: "file_upload",
            id: "dri_upload000001",
            item,
            part_size_bytes: 4,
            part_count: 1,
            expires_at: "2026-12-07T16:00:00.000Z",
          });
        }
        if (url.endsWith("/parts")) {
          return Response.json({ method: "PUT", url: "https://storage.test/part/1", headers: {} });
        }
        return Response.json(item);
      },
      { preconnect: fetch.preconnect },
    ),
  });
  const options = { idempotencyKey: "option-key", headers: { "idempotency-key": "header-key" } };
  await client.files.upload({ name: "a.txt", data: new Uint8Array([1]) }, options);
  expect(sent).toHaveLength(4);
  expect(sent.map(({ init }) => new Headers(init?.headers).get("idempotency-key"))).toEqual([
    null,
    null,
    null,
    null,
  ]);
});

test("cancels an upload whose part fails", async () => {
  const { client, sent } = clientAnswering((url) => {
    if (url.startsWith("https://storage.test")) return new Response(null, { status: 403 });
    if (url.endsWith("/files/uploads")) {
      return Response.json({
        object: "file_upload",
        id: "dri_upload000001",
        item,
        part_size_bytes: 4,
        part_count: 1,
        expires_at: "2026-12-07T16:00:00.000Z",
      });
    }
    if (url.endsWith("/parts")) {
      return Response.json({
        object: "file_upload_part",
        part_number: 1,
        method: "PUT",
        url: "https://storage.test/part/1",
        size_bytes: 1,
        headers: {},
      });
    }
    return new Response(null, { status: 204 });
  });
  await expect(
    client.files.upload(
      { name: "a.txt", data: new Uint8Array([1]) },
      { headers: { "X-Shipmail-Organization": "org_requested", "Idempotency-Key": "old" } },
    ),
  ).rejects.toThrow("Upload of part 1 failed with status 403");
  expect([sent.at(-1)?.init?.method, sent.at(-1)?.url]).toEqual([
    "DELETE",
    "https://api.test.com/v1/files/uploads/dri_upload000001",
  ]);
  expect(new Headers(sent.at(-1)?.init?.headers).has("Idempotency-Key")).toBe(false);
  expect(new Headers(sent.at(-1)?.init?.headers).get("X-Shipmail-Organization")).toBe(
    "org_requested",
  );
  expect(
    new Headers(sent.find((r) => r.url.startsWith("https://storage.test"))?.init?.headers).has(
      "X-Shipmail-Organization",
    ),
  ).toBe(false);
});

function storageClient(
  storage: (init: RequestInit | undefined) => Response | Promise<Response>,
  timeout?: number,
): ShipmailClient {
  return new ShipmailClient({
    apiKey: "sm_live_test",
    baseUrl: "https://api.test.com/v1",
    maxRetries: 0,
    timeout,
    fetch: Object.assign(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://storage.test")) return storage(init);
        if (url.endsWith("/files/uploads")) {
          return Response.json({
            object: "file_upload",
            id: "dri_upload000001",
            item,
            part_size_bytes: 4,
            part_count: 1,
            expires_at: "2026-12-07T16:00:00.000Z",
          });
        }
        if (url.endsWith("/parts")) {
          return Response.json({ method: "PUT", url: "https://storage.test/part/1", headers: {} });
        }
        if (url.endsWith("/download")) return Response.json({ url: "https://storage.test/o" });
        return Response.json(item);
      },
      { preconnect: fetch.preconnect },
    ),
  });
}

function trickle(count: number, interval: number, stallAfter = false): Response {
  let sentBytes = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (sentBytes === count) {
          if (stallAfter) return new Promise<void>(() => undefined);
          controller.close();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, interval));
        sentBytes += 1;
        controller.enqueue(new Uint8Array([65]));
      },
    }),
  );
}

test("a download that keeps sending runs past the timeout", async () => {
  const client = storageClient(() => trickle(8, 20), 60);
  const bytes = await client.files.download("dri_file0000001");
  expect(new TextDecoder().decode(bytes)).toBe("AAAAAAAA");
});

test("a download that stops sending ends at the client's timeout", async () => {
  const client = storageClient(() => trickle(2, 10, true), 60);
  await expect(client.files.download("dri_file0000001")).rejects.toThrow(
    "The storage transfer timed out",
  );
});

test("a download whose storage never answers ends at the call's timeout", async () => {
  const client = storageClient(
    (init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
  );
  await expect(client.files.download("dri_file0000001", { timeout: 50 })).rejects.toThrow();
});

test("a PUT that keeps consuming bytes runs past its inactivity timeout", async () => {
  jest.useFakeTimers();
  try {
    const data = new Uint8Array(4 * 65536);
    const client = storageClient(async (init) => {
      expect(new Headers(init?.headers).get("Content-Length")).toBe(String(data.length));
      const reader = new Response(init?.body).body?.getReader();
      if (!reader) throw new Error("Missing PUT body");
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        jest.advanceTimersByTime(35);
        init?.signal?.throwIfAborted();
      }
      expect(size).toBe(data.length);
      return new Response(null);
    });
    expect(
      (
        await client.fetchExternal("https://storage.test/part", {
          method: "PUT",
          body: data,
          timeout: 100,
        })
      ).ok,
    ).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

test("an upload part has a time limit only when the call or the client sets one", async () => {
  const slowPut = (): Promise<Response> =>
    new Promise((resolve) => setTimeout(() => resolve(new Response(null)), 120));
  const stalledPut = (init: RequestInit | undefined): Promise<Response> =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  const data = new Uint8Array([1]);
  expect(await storageClient(slowPut).files.upload({ name: "a.txt", data })).toEqual(item);
  await expect(
    storageClient(stalledPut).files.upload({ name: "a.txt", data }, { timeout: 40 }),
  ).rejects.toThrow();
  await expect(
    storageClient(stalledPut, 40).files.upload({ name: "a.txt", data }),
  ).rejects.toThrow();
});
