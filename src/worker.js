import { handleMcp } from "./mcp.js";
import { findApp, readLibrary, searchApps } from "./search.js";
import { appMarkdown, libraryMarkdown, llmsText, renderAppPage } from "./pages.js";
import { readPublisherQueue } from "./directory.js";
import { withSecurityHeaders } from "./security-headers.js";

export default {
  async fetch(request, env) {
    return withSecurityHeaders(await route(request, env));
  },
};

async function route(request, env) {
  {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      return handleMcp(request, url, env?.PUBLISHER_PREVIEW === "true", env?.PUBLISHER_RELEASE === "true");
    }
    const markdown = { "Content-Type": "text/markdown; charset=utf-8" };
    if (url.pathname === "/apps.md") return new Response(libraryMarkdown(await readLibrary()), { headers: markdown });
    if (url.pathname === "/llms.txt") {
      const source = await env.ASSETS.fetch(request);
      if (!source.ok) return source;
      return new Response(llmsText(await source.text(), await readLibrary()), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    const appMd = url.pathname.match(/^\/apps\/([a-z0-9-]{1,64})\.md$/);
    if (appMd) {
      const app = await findApp(appMd[1]);
      if (app && app.slug !== appMd[1]) return Response.redirect(`${url.origin}/apps/${app.slug}.md${url.search}`, 301);
      return app ? new Response(appMarkdown(app), { headers: markdown }) : new Response("App not found\n", { status: 404 });
    }
    const appPage = url.pathname.match(/^\/apps\/([a-z0-9-]{1,64})\/?$/);
    if (appPage && !["admin", "app", "manage"].includes(appPage[1])) {
      const app = await findApp(appPage[1]);
      if (app && app.slug !== appPage[1]) return Response.redirect(`${url.origin}/apps/${app.slug}/${url.search}`, 301);
      if (!url.pathname.endsWith("/")) return Response.redirect(`${url.origin}/apps/${appPage[1]}/${url.search}`, 308);
      const page = await env.ASSETS.fetch(new Request(new URL("/apps/app/", url), request));
      if (!app) return new Response(page.body, { status: 404, headers: page.headers });
      return renderAppPage(page, app);
    }
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const appApi = url.pathname.match(/^\/api\/apps\/([a-z0-9-]{1,64})$/);
    if (appApi && request.method === "GET") {
      const app = await findApp(appApi[1]);
      return app ? Response.json({ app }) : Response.json({ error: "App not found" }, { status: 404 });
    }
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
  }
}
