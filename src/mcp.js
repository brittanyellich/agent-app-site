import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { searchApps } from "./search.js";

const appResult = z.object({
  name: z.string(),
  description: z.string(),
  status: z.string(),
  libraryUrl: z.url(),
  setupUrl: z.url().optional(),
  mcpUrl: z.url().optional(),
  sourceUrl: z.url().optional(),
});

const handler = createMcpHandler(() => {
  const server = new McpServer({ name: "agent-apps", version: "1.0.0" });
  server.registerTool("search_apps", {
    description: "Find Atmosphere apps by name or by task. Results include readiness and setup links. A missing MCP URL means the library has no confirmed endpoint for that app.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: z.object({
      query: z.string().trim().max(200).optional().describe("A task or app name, such as save books. Omit to browse the whole library."),
      connectableOnly: z.boolean().optional().describe("Only include apps with a known MCP endpoint."),
    }).strict(),
    outputSchema: z.object({ apps: z.array(appResult) }),
  }, async ({ query = "", connectableOnly = false }) => {
    const apps = searchApps(query)
      .filter((app) => !connectableOnly || app.mcpUrl)
      .map(({ name, description, status, setupUrl, mcpUrl, sourceUrl }) => ({
        name, description, status, setupUrl, mcpUrl, sourceUrl,
        libraryUrl: "https://agentapps.at/apps/?" + new URLSearchParams({ q: name }),
      }));
    const structuredContent = { apps };
    return {
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    };
  });
  return server;
});

export function handleMcp(request, url) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return new Response("Origin not allowed", { status: 403 });
  }
  return handler.fetch(request);
}
