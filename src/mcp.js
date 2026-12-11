import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { searchApps } from "./search.js";
import { editReviewUrl, reviewUrl } from "../dist/apps/manage/handoff.js";

const appResult = z.object({
  name: z.string(),
  description: z.string(),
  status: z.string(),
  libraryUrl: z.url(),
  setupUrl: z.url().optional(),
  mcpUrl: z.url().optional(),
  sourceUrl: z.url().optional(),
});

function makeServer(publisherOrigin) {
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
    const apps = (await searchApps(query))
      .filter((app) => !connectableOnly || app.mcpUrl)
      .map(({ name, description, status, setupUrl, mcpUrl, sourceUrl, slug }) => ({
        name, description, status, setupUrl, mcpUrl, sourceUrl,
        libraryUrl: `https://agentapps.at/apps/${slug}/`,
      }));
    const structuredContent = { apps };
    return {
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    };
  });
  if (publisherOrigin) {
    const httpsUrl = z.url({ protocol: /^https$/ }).max(512).refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password;
    }, "Use an HTTPS URL without credentials");
    server.registerTool("prepare_app_listing", {
      description: "Prepare public listing details and return a link for the publisher to review in the browser. This prepares a proposal only. The publisher signs in and confirms any write separately.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: z.object({
        name: z.string().trim().min(1).max(80),
        summary: z.string().trim().min(1).max(150),
        description: z.string().trim().max(1500).optional(),
        setupUrl: httpsUrl,
        mcpUrl: httpsUrl,
        sourceUrl: httpsUrl.optional(),
        community: z.boolean().optional().describe("Also publish the Lexicon Community app profile. It is the app's own identity record, one per account, so set appAccount to the app's dedicated account."),
        appAccount: z.string().trim().max(253).optional().describe("Handle or DID of the app's own account, used for the Lexicon Community app profile. Not the creator's personal account."),
        store: z.boolean().optional(),
      }).strict(),
      outputSchema: z.object({ reviewUrl: z.url() }),
    }, async (input) => {
      const data = { reviewUrl: reviewUrl(publisherOrigin, input) };
      return {
        structuredContent: data,
        content: [{ type: "text", text: `Review this proposed listing in your browser: ${data.reviewUrl}` }],
      };
    });
    server.registerTool("prepare_listing_title_edit", {
      description: "Propose a title change for an existing Agent Apps or AT Store record. Returns a browser review link. The record is only changed if its publisher signs in and confirms the edit.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: z.object({
        uri: z.string().max(512).describe("Full at:// record URI, including its publisher DID, collection, and record key."),
        title: z.string().trim().min(1).max(80),
      }).strict(),
      outputSchema: z.object({ reviewUrl: z.url() }),
    }, async (input) => {
      try {
        const data = { reviewUrl: editReviewUrl(publisherOrigin, input) };
        return {
          structuredContent: data,
          content: [{ type: "text", text: `Review the proposed title change in your browser: ${data.reviewUrl}` }],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error.message }] };
      }
    });
  }
  return server;
}

const handler = createMcpHandler(() => makeServer());
const releaseHandler = createMcpHandler(() => makeServer("https://agentapps.at"));

export function handleMcp(request, url, publisherPreview = false, publisherRelease = false) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return new Response("Origin not allowed", { status: 403 });
  }
  if (publisherPreview && url.hostname === "127.0.0.1" && url.protocol === "http:") {
    return createMcpHandler(() => makeServer(url.origin)).fetch(request);
  }
  if (publisherRelease && url.origin === "https://agentapps.at") return releaseHandler.fetch(request);
  return handler.fetch(request);
}
