const fields = {
  appAccount: 253, name: 80, summary: 150, description: 1500, setupUrl: 512, mcpUrl: 512, sourceUrl: 512,
};
const booleans = ["community", "store"];

export function listingDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid listing draft.");
  const draft = {};
  for (const [name, max] of Object.entries(fields)) {
    const value = input[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > max) throw new Error("Invalid listing draft field.");
    if (name === "appAccount" && !/^@?[a-zA-Z0-9.-]{1,253}$|^did:[a-z0-9]+:[a-zA-Z0-9._:%-]+$/.test(value.trim())) throw new Error("Invalid app account.");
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

const listingUriPattern = /^at:\/\/(did:[a-z0-9]+:[a-zA-Z0-9._:%-]+)\/(at\.agentapps\.listing|fyi\.atstore\.listing\.detail)\/([234567abcdefghijklmnopqrstuvwxyz]{13})$/;

export function listingEdit(input) {
  const target = typeof input?.uri === "string" && input.uri.length <= 512 && listingUriPattern.exec(input.uri);
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  if (!target || !title || title.length > 80) {
    throw new Error("Provide an Agent Apps or AT Store record URI and a title of 1 to 80 characters.");
  }
  return { uri: input.uri, did: target[1], collection: target[2], title };
}

export function editReviewUrl(origin, draft) {
  const { uri, title } = listingEdit(draft);
  const url = new URL("/apps/manage/", origin);
  url.hash = new URLSearchParams({ edit: JSON.stringify({ uri, title }) }).toString();
  return url.href;
}

export function readReviewEdit(hash) {
  if (hash.length > 6000) throw new Error("The proposed edit is too large.");
  const payload = new URLSearchParams(hash.slice(1)).get("edit");
  return payload === null ? null : listingEdit(JSON.parse(payload));
}

export function resolveOwnedEdit(input, did, records) {
  const edit = listingEdit(input);
  if (edit.did !== did) throw new Error("Sign in as the Atmosphere account that published this listing.");
  const record = records[edit.collection]?.find(({ uri }) => uri === edit.uri);
  if (!record) throw new Error("This listing is no longer available in your account.");
  return { edit, record };
}
