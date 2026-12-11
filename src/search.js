import apps from "../showcase.json" with { type: "json" };
import { readCatalog } from "./catalog.js";

const stopWords = new Set(["a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"]);
export async function searchApps(query) {
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [])]
    .filter((term) => !stopWords.has(term));
  const catalog = await readCatalog(apps);
  return catalog.filter((app) => {
    const searchableText = [app.name, app.description, app.prompt].join(" ").toLowerCase();
    return terms.every((term) => searchableText.includes(term));
  });
}
