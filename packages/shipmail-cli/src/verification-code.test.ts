import { expect, test } from "bun:test";

import { runCli } from "./cli.js";

test("messages send passes the verification code unchanged and refuses an incomplete option", async () => {
  const args = [
    "messages",
    "send",
    "--mailbox-id",
    "mbx_1",
    "--to",
    "reader@example.com",
    "--subject",
    "Sign in",
    "--text",
    "Code: 012345",
    "--verification-code",
  ];
  const code = { code: "012345", origin: "https://app.example.com" };
  const requests: unknown[] = [];
  const output = { write: () => undefined };
  const options = {
    env: { SHIPMAIL_API_KEY: "sm_test" },
    stdout: output,
    stderr: output,
    fetch: (async (_input: unknown, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return Response.json({ object: "message", id: "msg_1" });
    }) as typeof fetch,
  };
  expect(await runCli([...args, JSON.stringify(code)], options)).toBe(0);
  expect(await runCli([...args, '{"code":"012345"}'], options)).not.toBe(0);
  expect(requests).toEqual([expect.objectContaining({ verification_code: code })]);
});
