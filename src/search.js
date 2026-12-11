import apps from "../showcase.json" with { type: "json" };
import { readCatalog } from "./catalog.js";
import { readPublishedApps } from "./directory.js";

const stopWords = new Set(["a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"]);
const site = (url) => url && new URL(url).host;

// Approved publishers' records come first. Curated cards fill in apps that are not published yet.
export async function readLibrary(fetchJson = fetch) {
  const [published, curated] = await Promise.all([readPublishedApps(fetchJson), readCatalog(apps, fetchJson)]);
  const publishedSites = new Map(published.map((app) => [site(app.setupUrl), app]));
  const merged = published.map((app) => {
    const card = curated.find((item) => site(item.setupUrl) === site(app.setupUrl));
    return card?.prompt ? { prompt: card.prompt, ...app } : app;
  });
  return [...merged, ...curated.filter((card) => !publishedSites.has(site(card.setupUrl)))];
}

export async function searchApps(query, fetchJson = fetch) {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])]
    .filter((term) => !stopWords.has(term));
  const catalog = await readLibrary(fetchJson);
  return catalog.filter((app) => {
    const searchableText = [app.name, app.description, app.prompt].join(" ").toLowerCase();
    return terms.every((term) => searchableText.includes(term));
  });
}
