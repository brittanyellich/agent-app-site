import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.js";

function send(method, params, headers = {}, env) {
  return worker.fetch(new Request("https://agentapps.at/mcp", {
    method: "POST",
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), env);
}

async function read(response) {
  assert.equal(response.status, 200);
  if (response.headers.get("Content-Type").startsWith("text/event-stream")) {
    const line = (await response.text()).split("\n").find((line) => line.startsWith("data:"));
    return JSON.parse(line.slice(5));
  }
  return response.json();
}

test("negotiates Streamable HTTP and advertises only a read-only search tool", async () => {
  const initialized = await read(await send("initialize", {
    protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "site-test", version: "1" },
  }));
  assert.equal(initialized.result.serverInfo.name, "agent-apps");
  const list = await read(await send("tools/list", {}));
  assert.deepEqual(list.result.tools.map(({ name }) => name), ["search_apps"]);
  assert.equal(list.result.tools[0].annotations.readOnlyHint, true);
});

test("returns the REST catalog with MCP readiness filtering", async () => {
  const result = await read(await send("tools/call", {
    name: "search_apps", arguments: { query: "save books", connectableOnly: true },
  }));
  const rest = await worker.fetch(new Request("https://agentapps.at/api/apps?q=save+books"));
  const { apps } = await rest.json();
  assert.deepEqual(result.result.structuredContent.apps.map(({ name }) => name), apps.map(({ name }) => name));
  assert.equal(result.result.structuredContent.apps[0].mcpUrl, "https://tabhoard.at/mcp");
  const unavailable = await read(await send("tools/call", {
    name: "search_apps", arguments: { query: "book club reading", connectableOnly: true },
  }));
  assert.deepEqual(unavailable.result.structuredContent.apps, []);
});

test("rejects cross-origin browser requests and validates tool inputs", async () => {
  assert.equal((await send("tools/list", {}, { Origin: "https://other.example" })).status, 403);
  const invalid = await read(await send("tools/call", {
    name: "search_apps", arguments: { query: "x".repeat(201) },
  }));
  assert.ok(invalid.error || invalid.result.isError);
});

test("the publisher release offers review-link publishing tools on agentapps.at", async () => {
  const env = { PUBLISHER_RELEASE: "true" };
  const list = await read(await send("tools/list", {}, {}, env));
  assert.deepEqual(list.result.tools.map(({ name }) => name), [
    "search_apps", "list_publisher_listings", "prepare_app_listing", "prepare_listing_edit", "prepare_listing_title_edit",
  ]);
  assert.ok(list.result.tools.every(({ annotations }) => annotations.readOnlyHint));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 401, headers: { "WWW-Authenticate": 'Bearer resource_metadata="https://planner.crate.social/.well-known/oauth-protected-resource/mcp"' } });
  try {
    const call = await read(await send("tools/call", { name: "prepare_app_listing", arguments: {
      name: "Planner", summary: "Plan your week with your agent.", setupUrl: "https://planner.crate.social/", mcpUrl: "https://planner.crate.social/mcp",
      appAccount: "planner.crate.social",
    } }, {}, env));
    const result = call.result.structuredContent;
    assert.match(result.reviewUrl, /^https:\/\/agentapps\.at\/apps\/manage\/#draft=/);
    assert.equal(result.community, true);
    assert.equal(result.mcpCheck.status, "ok");
    assert.match(call.result.content[0].text, /App profile \(Lexicon Community\): yes, published from planner\.crate\.social/);
    assert.match(call.result.content[0].text, /add them in the editor/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a missing Accept header still gets 406, with instructions", async () => {
  const response = await worker.fetch(new Request("https://agentapps.at/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }));
  assert.equal(response.status, 406);
  const { error } = await response.json();
  assert.match(error.message, /Accept: application\/json, text\/event-stream/);
});
