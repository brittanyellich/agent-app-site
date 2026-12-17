import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { searchApps } from "./search.js";
import { editReviewUrl, listingDraft, reviewUrl } from "../dist/apps/manage/handoff.js";
import { checkMcpUrl, listPublisherListings } from "./publisher-tools.js";

const fetchLive = (...args) => fetch(...args);
const imagesNote = "Images: iconUrl and heroUrl (cover) links are carried into the editor and saved as links. To upload image files or screenshots instead, add them in the editor before publishing.";
const mcpCheck = z.object({ status: z.enum(["ok", "warning"]), detail: z.string() });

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
    const focus = z.object({ x: z.number().int().min(0).max(100), y: z.number().int().min(0).max(100) }).strict()
      .describe("Cover focus point, in percent from the top left. Used to crop the cover image.");
    const appAccount = z.string().trim().max(253).describe("Handle or DID of the app's own account. Its Lexicon Community app profile is published from that account, not the creator's personal account. Giving it turns community on unless community is false.");
    const community = z.boolean().describe("Publish the Lexicon Community app profile, the app's own identity record. Defaults to true when appAccount is given, otherwise false.");
    const imageFields = {
      iconUrl: httpsUrl.optional().describe("HTTPS link to a square app icon, ideally 512px."),
      heroUrl: httpsUrl.optional().describe("HTTPS link to a cover image."),
      heroAlt: z.string().trim().max(300).optional().describe("Description of the cover image for screen readers."),
      coverFocus: focus.optional(),
    };
    const summaryOf = (draft) => [
      `App profile (Lexicon Community): ${draft.community ? `yes, published from ${draft.appAccount ?? "the app account the publisher enters"}` : "no"}.`,
      imagesNote,
      "Nothing is published until the publisher signs in and confirms in the browser.",
    ];

    server.registerTool("list_publisher_listings", {
      description: "List the Agent Apps listings a publisher has already published, by handle or DID, with icon and cover status and whether the publisher is approved for the library. Check this before preparing a listing so you don't create a duplicate.",
      annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: z.object({
        publisher: z.string().trim().min(1).max(253).describe("The publisher's handle, such as you.example.com, or DID."),
      }).strict(),
      outputSchema: z.object({
        did: z.string(),
        handle: z.string().optional(),
        libraryApproval: z.enum(["approved", "not approved", "unknown"]),
        listings: z.array(z.object({
          uri: z.string(), name: z.string(), summary: z.string(), setupUrl: z.string(), mcpUrl: z.string(),
          sourceUrl: z.string().optional(), profileUri: z.string().optional(),
          icon: z.enum(["uploaded", "link", "missing"]), cover: z.enum(["uploaded", "link", "missing"]),
          coverFocus: z.object({ x: z.number(), y: z.number() }).optional(), screenshots: z.number(),
        })),
      }),
    }, async ({ publisher }) => {
      try {
        const data = await listPublisherListings(publisher, fetchLive);
        const lines = data.listings.map((item) => `- ${item.name} (${item.uri}): icon ${item.icon}, cover ${item.cover}, ${item.screenshots} screenshots${item.profileUri ? ", app profile linked" : ""}`);
        return {
          structuredContent: data,
          content: [{ type: "text", text: `${data.handle ?? data.did} has ${data.listings.length} listing(s); library approval: ${data.libraryApproval}.\n${lines.join("\n")}` }],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error.message }] };
      }
    });

    server.registerTool("prepare_app_listing", {
      description: "Prepare public listing details and return a link for the publisher to review in the browser. This prepares a proposal only. The publisher signs in and confirms any write separately. Checks the MCP endpoint and warns if it doesn't answer like one. Use list_publisher_listings first to avoid duplicates.",
      annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: z.object({
        name: z.string().trim().min(1).max(80),
        summary: z.string().trim().min(1).max(150),
        description: z.string().trim().max(1500).optional(),
        setupUrl: httpsUrl,
        mcpUrl: httpsUrl,
        sourceUrl: httpsUrl.optional(),
        community: community.optional(),
        appAccount: appAccount.optional(),
        store: z.boolean().optional(),
        ...imageFields,
      }).strict(),
      outputSchema: z.object({ reviewUrl: z.url(), community: z.boolean(), appAccount: z.string().optional(), mcpCheck, notes: z.array(z.string()) }),
    }, async (input) => {
      const draft = listingDraft(input);
      const check = await checkMcpUrl(draft.mcpUrl, fetchLive);
      const notes = summaryOf(draft);
      if (check.status === "warning") notes.unshift(`Warning: ${check.detail}`);
      const data = {
        reviewUrl: reviewUrl(publisherOrigin, input), community: draft.community,
        ...(draft.appAccount && { appAccount: draft.appAccount }), mcpCheck: check, notes,
      };
      return {
        structuredContent: data,
        content: [{ type: "text", text: `Review this proposed listing in your browser: ${data.reviewUrl}\n${notes.join("\n")}` }],
      };
    });

    const editInput = {
      uri: z.string().max(512).describe("Full at:// record URI, including its publisher DID, collection, and record key. Find it with list_publisher_listings."),
      title: z.string().trim().min(1).max(80).optional(),
      summary: z.string().trim().min(1).max(150).optional(),
      description: z.string().trim().max(1500).optional(),
      setupUrl: httpsUrl.optional(),
      mcpUrl: httpsUrl.optional(),
      sourceUrl: httpsUrl.optional(),
      community: community.optional(),
      appAccount: appAccount.optional(),
      ...imageFields,
    };
    const prepareEdit = async (input) => {
      try {
        const reviewUrl = editReviewUrl(publisherOrigin, input);
        const { uri, ...changes } = input;
        const notes = [];
        if (changes.mcpUrl) {
          const check = await checkMcpUrl(changes.mcpUrl, fetchLive);
          if (check.status === "warning") notes.push(`Warning: ${check.detail}`);
        }
        if (changes.appAccount && changes.community !== false) notes.push(`App profile (Lexicon Community): yes, published from ${changes.appAccount}.`);
        notes.push("The record is only changed if its publisher signs in and confirms the edit in the browser.");
        const data = { reviewUrl, changed: Object.keys(changes), notes };
        return {
          structuredContent: data,
          content: [{ type: "text", text: `Review the proposed changes in your browser: ${reviewUrl}\n${notes.join("\n")}` }],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error.message }] };
      }
    };
    const editOutput = z.object({ reviewUrl: z.url(), changed: z.array(z.string()), notes: z.array(z.string()) });
    server.registerTool("prepare_listing_edit", {
      description: "Propose changes to an existing Agent Apps listing: title, summary, description, setup, MCP or source URL, app account and profile, image links, or cover focus. AT Store records accept title changes only. Returns a browser review link; the record is only changed if its publisher signs in and confirms.",
      annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: z.object(editInput).strict(),
      outputSchema: editOutput,
    }, prepareEdit);
    server.registerTool("prepare_listing_title_edit", {
      description: "Propose a title change for an existing Agent Apps or AT Store record. Returns a browser review link. The record is only changed if its publisher signs in and confirms the edit. For other fields, use prepare_listing_edit.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: z.object({
        uri: editInput.uri,
        title: z.string().trim().min(1).max(80),
      }).strict(),
      outputSchema: editOutput,
    }, prepareEdit);
  }
  return server;
}

const handler = createMcpHandler(() => makeServer());
const releaseHandler = createMcpHandler(() => makeServer("https://agentapps.at"));

const acceptHelp = "MCP over Streamable HTTP needs the header Accept: application/json, text/event-stream. Responses may arrive as JSON or as an event stream with one data: line per message. An MCP client library handles this for you.";

// Keeps the spec's 406 but explains the fix, since a bare 406 is opaque to simple clients.
async function explainNotAcceptable(response) {
  const resolved = await response;
  if (resolved.status !== 406) return resolved;
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: acceptHelp } }, { status: 406 });
}

export function handleMcp(request, url, publisherPreview = false, publisherRelease = false) {
  return explainNotAcceptable(routeMcp(request, url, publisherPreview, publisherRelease));
}

const endpointHelp = `# Agent Apps MCP endpoint

This is an MCP server (Streamable HTTP). Add https://agentapps.at/mcp to an MCP client, or send JSON-RPC requests with POST and the header Accept: application/json, text/event-stream.

Tools: search_apps finds apps by task, and the publisher tools prepare listings for a person to review.

For agents: read https://agentapps.at/llms.txt to learn what this site offers, including the plain HTTP API at /api/apps.
`;
const allow = "GET, HEAD, POST, OPTIONS";

// Only POST carries MCP messages. Other methods get a plain explanation instead of a bare JSON-RPC error.
function explainEndpoint(request) {
  const headers = { Allow: allow, "Cache-Control": "no-store" };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const wantsStream = (request.headers.get("Accept") ?? "").includes("text/event-stream");
  if ((request.method === "GET" || request.method === "HEAD") && !wantsStream) {
    return new Response(request.method === "HEAD" ? null : endpointHelp, { headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8", Link: '</llms.txt>; rel="describedby"' } });
  }
  if (wantsStream && request.method === "GET") {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "This server has no GET event stream. Send JSON-RPC requests with POST. About this site: https://agentapps.at/llms.txt" } }, { status: 405, headers });
  }
  return new Response(`${request.method} isn't supported here. Send MCP requests with POST.\nAbout this site: https://agentapps.at/llms.txt\n`, { status: 405, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

function routeMcp(request, url, publisherPreview, publisherRelease) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) {
    return new Response("Origin not allowed", { status: 403 });
  }
  if (request.method !== "POST") return explainEndpoint(request);
  if (publisherPreview && url.hostname === "127.0.0.1" && url.protocol === "http:") {
    return createMcpHandler(() => makeServer(url.origin)).fetch(request);
  }
  if (publisherRelease && url.origin === "https://agentapps.at") return releaseHandler.fetch(request);
  return handler.fetch(request);
}
