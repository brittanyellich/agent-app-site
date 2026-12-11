import apps from "../showcase.json" with { type: "json" };

const stopWords = new Set(["a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"]);
const searchIndex = apps.map((app) => ({
  app,
  searchableText: [app.name, app.description, app.prompt].join(" ").toLowerCase(),
}));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (url.pathname !== "/api/apps") {
      return Response.json({ error: "Unknown API route" }, { status: 404 });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, {
        status: 405,
        headers: { Allow: "GET" },
      });
    }

    const query = url.searchParams.get("q") ?? "";
    const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])]
      .filter((term) => !stopWords.has(term));
    const matches = searchIndex
      .filter(({ searchableText }) => terms.every((term) => searchableText.includes(term)))
      .map(({ app }) => app);
    return Response.json({ apps: matches });
  },
};
