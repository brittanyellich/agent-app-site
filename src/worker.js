import { handleMcp } from "./mcp.js";
import { searchApps } from "./search.js";
import { readPublisherQueue } from "./directory.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") return handleMcp(request, url, env?.PUBLISHER_PREVIEW === "true");
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (url.pathname !== "/api/apps" && url.pathname !== "/api/publishers") {
      return Response.json({ error: "Unknown API route" }, { status: 404 });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, {
        status: 405,
        headers: { Allow: "GET" },
      });
    }

    if (url.pathname === "/api/publishers") {
      try {
        return Response.json({ publishers: await readPublisherQueue() }, { headers: { "Cache-Control": "no-store" } });
      } catch {
        return Response.json({ error: "Publisher discovery is unavailable" }, { status: 502 });
      }
    }
    const query = url.searchParams.get("q") ?? "";
    return Response.json({ apps: await searchApps(query) });
  },
};
