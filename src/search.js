import apps from "../showcase.json" with { type: "json" };

const stopWords = new Set(["a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"]);
const searchIndex = apps.map((app) => ({
  app,
  searchableText: [app.name, app.description, app.prompt].join(" ").toLowerCase(),
}));

export function searchApps(query) {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])]
    .filter((term) => !stopWords.has(term));
  return searchIndex
    .filter(({ searchableText }) => terms.every((term) => searchableText.includes(term)))
    .map(({ app }) => app);
}
