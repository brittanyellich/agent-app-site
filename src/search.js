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
    const source = apps.find((item) => item.slug && item.listing?.uri === app.uri);
    const pinned = source ? { slug: source.slug } : {};
    return {
      ...(card?.sourceUrl && card.setupUrl === app.setupUrl && { sourceUrl: card.sourceUrl }),
      ...(card?.prompt && { prompt: card.prompt }),
      ...app,
      ...pinned,
    };
  });
  return withSlugs([...merged, ...curated.filter((card) => !publishedSites.has(site(card.setupUrl)))]);
}

const reservedSlugs = new Set(["admin", "app", "manage"]);
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slugOf = (name) => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "app";

// A curated card can pin a stable slug for its linked listing. Other apps get slugs from their names.
// A pinned app also answers at its name slug when no other app uses it, so renames keep old links working.
function withSlugs(apps) {
  const used = new Set(reservedSlugs);
  const pinned = apps.map((app) => {
    const ok = typeof app.slug === "string" && slugPattern.test(app.slug) && app.slug.length <= 64 && !used.has(app.slug);
    if (ok) used.add(app.slug);
    return ok;
  });
  const slugged = apps.map((app, index) => {
    if (pinned[index]) return app;
    const base = slugOf(app.name);
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    used.add(slug);
    return { ...app, slug };
  });
  return slugged.map((app, index) => {
    const alias = slugOf(app.name);
    if (!pinned[index] || used.has(alias)) return app;
    used.add(alias);
    return { ...app, aliases: [alias] };
  });
}

export async function findApp(slug, fetchJson = fetch) {
  const library = await readLibrary(fetchJson);
  return library.find((app) => app.slug === slug) ?? library.find((app) => app.aliases?.includes(slug));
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
