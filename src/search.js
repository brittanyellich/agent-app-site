import apps from "../showcase.json" with { type: "json" };
import { readCatalog } from "./catalog.js";
import { readPublishedApps } from "./directory.js";

const stopWords = new Set(["a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"]);
const site = (url) => url && new URL(url).hostname;

const hosts = (app) => [app.setupUrl, app.mcpUrl].filter(Boolean).map(site);

// Approved publishers' records come first. Curated cards fill in apps that are not published yet.
// Only a record whose URI a curated card pins can replace that card or inherit its prompt and slug.
// Unpinned records on a curated card's hosts are left out, so an approved publisher can't impersonate a curated app.
export async function readLibrary(fetchJson = fetch) {
  const [published, curated] = await Promise.all([readPublishedApps(fetchJson), readCatalog(apps, fetchJson)]);
  const protectedHosts = new Set(apps.flatMap(hosts));
  const merged = published.flatMap((app) => {
    const index = apps.findIndex((item) => item.listing?.uri === app.uri);
    if (index < 0) return hosts(app).some((host) => protectedHosts.has(host)) ? [] : [app];
    const source = apps[index];
    const card = curated[index];
    return [{
      ...(card.sourceUrl && card.setupUrl === app.setupUrl && { sourceUrl: card.sourceUrl }),
      ...(card.prompt && { prompt: card.prompt }),
      ...app,
      ...(source.slug && { slug: source.slug }),
    }];
  });
  const shown = new Set(merged.map((app) => app.uri));
  return withSlugs([...merged, ...curated.filter((card, index) => !shown.has(apps[index].listing?.uri))]);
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
