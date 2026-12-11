const fields = {
  name: 80, summary: 150, description: 1500, setupUrl: 512, mcpUrl: 512, sourceUrl: 512,
};
const booleans = ["community", "store"];

export function listingDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid listing draft.");
  const draft = {};
  for (const [name, max] of Object.entries(fields)) {
    const value = input[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > max) throw new Error("Invalid listing draft field.");
    if (name.endsWith("Url")) {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("Use HTTPS URLs without credentials.");
    }
    draft[name] = value.trim();
  }
  if (!draft.name || !draft.summary || !draft.setupUrl || !draft.mcpUrl) throw new Error("The draft is missing required app details.");
  for (const name of booleans) {
    if (input[name] !== undefined && typeof input[name] !== "boolean") throw new Error("Invalid listing destination.");
    draft[name] = input[name] === true;
  }
  return draft;
}

export function reviewUrl(origin, draft) {
  const url = new URL("/apps/manage/", origin);
  url.hash = new URLSearchParams({ draft: JSON.stringify(listingDraft(draft)) }).toString();
  return url.href;
}

export function readReviewDraft(hash) {
  if (hash.length > 20000) throw new Error("The proposed draft is too large.");
  const payload = new URLSearchParams(hash.slice(1)).get("draft");
  return payload === null ? null : listingDraft(JSON.parse(payload));
}
