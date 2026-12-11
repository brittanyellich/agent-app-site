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
  return withSlugs([...merged, ...curated.filter((card) => !publishedSites.has(site(card.setupUrl)))]);
}

const reservedSlugs = new Set(["admin", "app", "manage"]);
function withSlugs(apps) {
  const used = new Set(reservedSlugs);
  return apps.map((app) => {
    const base = app.name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "app";
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return { ...app, slug };
  });
}

export async function findApp(slug, fetchJson = fetch) {
  return (await readLibrary(fetchJson)).find((app) => app.slug === slug);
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
