import { expect, test } from "bun:test";

import { runCli } from "./cli.js";

const batch = ["messages", "send-batch", "--messages"];
const newsletter = ["newsletters", "update", "nws_1", "--blocks"];
const segment = ["audiences", "segments", "create", "aud_1", "--name", "Team", "--definition"];
const automation = ["automations", "create", "--name", "Brief", "--definition"];
const manual = {
  trigger: { type: "manual", mailbox_ids: ["mbx_1"] },
  conditions: [],
  actions: [{ type: "archive_trigger_message" }],
  scope: { mailbox_ids: ["mbx_1"], calendar_addresses: [] },
  mode: "draft",
};
const message = {
  from: "sender@example.com",
  to: ["a@example.com"],
  subject: "Hello",
  text: "Hello",
};

const invalid: [string, string[], unknown][] = [
  ["batch envelope", batch, [{ subject: "hello" }]],
  ["required button fields", newsletter, [{ type: "button" }]],
  ["table cells", newsletter, [{ type: "table", headers: ["a"], rows: [[1]] }]],
  ["block visibility", newsletter, [{ type: "divider", visibility: { channel: "private" } }]],
  ["newsletter gallery", newsletter, [{ type: "gallery", images: [{ alt: "missing URL" }] }]],
  ["segment kind", segment, { match: "all", rules: [{ kind: "unknown" }] }],
  [
    "segment operator",
    segment,
    { match: "all", rules: [{ kind: "merge_field", operator: "equals", field: "name" }] },
  ],
  [
    "segment presence",
    segment,
    {
      match: "all",
      rules: [{ kind: "merge_field", operator: "is_set", field: "city", value: "Paris" }],
    },
  ],
  ["automation action", automation, { ...manual, actions: [{ type: "move_trigger_message" }] }],
  ["automation trigger", automation, { ...manual, trigger: { type: "scheduled" } }],
  [
    "automation conditions",
    automation,
    { ...manual, conditions: [{ type: "has_attachment", value: "no" }] },
  ],
  [
    "automation scope",
    automation,
    { ...manual, scope: { mailbox_ids: [false], calendar_addresses: [] } },
  ],
  [
    "subscriber fields",
    ["audiences", "subscribers", "add-batch", "aud_1", "--subscribers"],
    [{ email_address: "a@example.com", merge_fields: { nested: {} } }],
  ],
  [
    "question",
    ["booking-pages", "update", "bkp_1", "--questions"],
    [{ type: "text", label: "Why?", required: 1 }],
  ],
  [
    "interval",
    ["booking-pages", "update", "bkp_1", "--date-overrides"],
    [
      {
        start_date: "2026-01-01",
        end_date: "2026-01-01",
        intervals: [{ start_minutes: 0, end_minutes: "no" }],
      },
    ],
  ],
];
for (const [label, command, input] of invalid) {
  test("rejects malformed " + label + " before sending a request", async () => {
    let calls = 0;
    let stderr = "";
    const code = await runCli([...command, JSON.stringify(input)], {
      env: { SHIPMAIL_API_KEY: "sm_live_test" },
      stdout: { write() {} },
      stderr: {
        write(value) {
          stderr += value;
        },
      },
      fetch: Object.assign(
        async () => {
          calls++;
          return Response.json({});
        },
        { preconnect: () => {} },
      ),
    });
    expect(calls).toBe(0);
    expect(code).toBe(1);
    expect(stderr).toContain(command[command.length - 1]);
    if (label === "segment operator" || label === "segment presence")
      expect(stderr).toContain("--definition.rules[0].value");
    if (label === "required button fields") expect(stderr).toContain("--blocks[0].label");
  });
}

test("keeps batch bodies and item errors intact when a sibling succeeds", async () => {
  const messages = [
    {
      subject: "Hi",
      from: message.from,
      text: message.text,
      to: message.to,
      headers: { "X-Order": "42" },
    },
    { ...message, attachments: [{ filename: "bad" }] },
  ];
  let output = "";
  let body: unknown;
  const code = await runCli([...batch, JSON.stringify(messages), "--idempotency-key", "batch-1"], {
    env: { SHIPMAIL_API_KEY: "sm_live_test" },
    stdout: {
      write(value) {
        output += value;
      },
    },
    fetch: Object.assign(
      async (_input: unknown, init?: RequestInit) => {
        body = init?.body;
        return Response.json({
          object: "message_batch",
          batch_id: "msgb_1",
          data: [
            { object: "message", id: "msg_1", status: "sent" },
            {
              object: "error",
              index: 1,
              status: 422,
              error: { type: "validation_error", message: "Missing content" },
            },
          ],
        });
      },
      { preconnect() {} },
    ),
  });
  expect(code).toBe(0);
  expect(body).toBe(JSON.stringify({ messages }));
  expect(output).toContain("0 sent msg_1");
  expect(output).toContain("1 refused 422 validation_error: Missing content");
});

test("keeps segment keys in input order for idempotent retries", async () => {
  const definition = {
    rules: [{ operator: "is_set", field: "city", kind: "merge_field", extra: true }],
    match: "any",
  };
  let body = "";
  const code = await runCli([...segment, JSON.stringify(definition), "--json"], {
    env: { SHIPMAIL_API_KEY: "sm_live_test" },
    stdout: { write() {} },
    fetch: Object.assign(
      async (_input: unknown, init?: RequestInit) => {
        body = String(init?.body);
        return Response.json({});
      },
      { preconnect() {} },
    ),
  });
  expect(code).toBe(0);
  expect(body).toContain(JSON.stringify(definition));
});
