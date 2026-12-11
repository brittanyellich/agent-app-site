import assert from "node:assert/strict";
import { test } from "node:test";
import { readReviewDraft } from "../dist/apps/manage/handoff.js";
import worker from "./worker.js";

const input = {
  name: "Tabhoard",
  summary: "Save books to your Atmosphere account.",
  setupUrl: "https://tabhoard.at/",
  mcpUrl: "https://tabhoard.at/mcp",
  store: true,
};

async function call(origin, method, params, enabled) {
  const response = await worker.fetch(new Request(origin + "/mcp", {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), { PUBLISHER_PREVIEW: enabled });
  assert.equal(response.status, 200);
  const body = await response.text();
  const event = body.split("\n").find((line) => line.startsWith("data:"));
  return JSON.parse(event ? event.slice(5) : body);
}

test("publishing preparation stays out of the public MCP", async () => {
  for (const [origin, enabled] of [["https://agentapps.at", "true"], ["http://127.0.0.1:18768", "false"]]) {
    const { result } = await call(origin, "tools/list", {}, enabled);
    assert.deepEqual(result.tools.map(({ name }) => name), ["search_apps"]);
  }
});

test("local MCP produces a browser review link without saving or publishing", async () => {
  const origin = "http://127.0.0.1:18768";
  const { result } = await call(origin, "tools/call", { name: "prepare_app_listing", arguments: input }, "true");
  const url = new URL(result.structuredContent.reviewUrl);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/apps/manage/");
  assert.equal(url.search, "");
  assert.deepEqual(readReviewDraft(url.hash), { ...input, community: false });
});

test("the editor rejects untrusted URLs and oversized proposals", () => {
  const hash = (draft) => "#draft=" + encodeURIComponent(JSON.stringify(draft));
  assert.throws(() => readReviewDraft(hash({ ...input, mcpUrl: "javascript:alert(1)" })), /HTTPS/);
  assert.throws(() => readReviewDraft(hash({ ...input, setupUrl: "https://name:secret@example.com" })), /credentials/);
  assert.throws(() => readReviewDraft("#draft=" + "x".repeat(21000)), /too large/);
});
