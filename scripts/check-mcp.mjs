import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const endpoint = new URL(process.argv[2] ?? "http://127.0.0.1:18767/mcp");
const client = new Client({ name: "agent-apps-smoke-test", version: "1.0.0" });

try {
  await client.connect(new StreamableHTTPClientTransport(endpoint));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name), ["search_apps"]);
  assert.equal(tools[0].annotations.readOnlyHint, true);

  const { structuredContent: result } = await client.callTool({
    name: "search_apps",
    arguments: { query: "save books", connectableOnly: true },
  });
  const { apps } = result;
  assert.deepEqual(apps.map(({ name }) => name), ["Tabhoard"]);
  assert.equal(apps[0].mcpUrl, "https://tabhoard.at/mcp");

  const { structuredContent: noMatch } = await client.callTool({
    name: "search_apps",
    arguments: { query: "plan my week", connectableOnly: true },
  });
  assert.deepEqual(noMatch.apps, []);
  console.log("MCP client connected, found search_apps, and verified both matching and empty results.");
} finally {
  await client.close();
}
