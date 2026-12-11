const fields = {
  appAccount: 253, name: 80, summary: 150, description: 1500, setupUrl: 512, mcpUrl: 512, sourceUrl: 512,
  iconUrl: 512, heroUrl: 512, heroAlt: 300,
};
const appAccountPattern = /^@?[a-zA-Z0-9.-]{1,253}$|^did:[a-z0-9]+:[a-zA-Z0-9._:%-]+$/;

function readField(name, value, max) {
  if (typeof value !== "string" || value.length > max) throw new Error("Invalid listing draft field.");
  if (name === "appAccount" && !appAccountPattern.test(value.trim())) throw new Error("Invalid app account.");
  if (name.endsWith("Url")) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Use HTTPS URLs without credentials.");
  }
  return value.trim();
}

// Accepts {x, y} from 0 to 100, or the editor's "x y" form, and returns the editor form.
function readFocus(value) {
  const point = typeof value === "string" ? /^(\d{1,3}) (\d{1,3})$/.exec(value)?.slice(1).map(Number) : [value?.x, value?.y];
  if (!point || !point.every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) throw new Error("Cover focus needs x and y from 0 to 100.");
  return `${point[0]} ${point[1]}`;
}
const booleans = ["community", "store"];

export function listingDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid listing draft.");
  const draft = {};
  for (const [name, max] of Object.entries(fields)) {
    if (input[name] !== undefined) draft[name] = readField(name, input[name], max);
  }
  if (input.coverFocus !== undefined) draft.coverFocus = readFocus(input.coverFocus);
  if (!draft.name || !draft.summary || !draft.setupUrl || !draft.mcpUrl) throw new Error("The draft is missing required app details.");
  for (const name of booleans) {
    if (input[name] !== undefined && typeof input[name] !== "boolean") throw new Error("Invalid listing destination.");
    draft[name] = input[name] === true;
  }
  // An app account only makes sense with the app profile, so it turns the profile on unless explicitly declined.
  if (input.community === undefined && draft.appAccount) draft.community = true;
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

const editFields = { ...fields, title: 80 };
const storeEditable = ["title"];

export function listingEdit(input) {
  const target = typeof input?.uri === "string" && input.uri.length <= 512 && listingUriPattern.exec(input.uri);
  if (!target) throw new Error("Provide an Agent Apps or AT Store record URI.");
  const changes = {};
  for (const [name, max] of Object.entries(editFields)) {
    if (input[name] === undefined || name === "name") continue;
    changes[name] = readField(name, input[name], max);
    if (["title", "summary", "setupUrl", "mcpUrl"].includes(name) && !changes[name]) throw new Error(`The ${name} can’t be empty.`);
  }
  if (input.name !== undefined && changes.title === undefined) changes.title = readField("name", input.name, 80);
  if (input.coverFocus !== undefined) changes.coverFocus = readFocus(input.coverFocus);
  if (input.community !== undefined) {
    if (typeof input.community !== "boolean") throw new Error("Invalid listing destination.");
    changes.community = input.community;
  } else if (changes.appAccount) changes.community = true;
  if (!Object.keys(changes).length) throw new Error("Propose at least one change.");
  if (target[2] === "fyi.atstore.listing.detail" && Object.keys(changes).some((name) => !storeEditable.includes(name))) {
    throw new Error("AT Store records accept title changes only. Edit the Agent Apps listing for other fields.");
  }
  return { uri: input.uri, did: target[1], collection: target[2], ...changes };
}

export function editReviewUrl(origin, input) {
  const { did, collection, ...edit } = listingEdit(input);
  const url = new URL("/apps/manage/", origin);
  url.hash = new URLSearchParams({ edit: JSON.stringify(edit) }).toString();
  return url.href;
}

// Turns an edit proposal into editor form values. The listing's "title" is the form's name field.
export function editFormFields({ uri, did, collection, title, ...changes }) {
  return { ...(title !== undefined && { name: title }), ...changes };
}

export function readReviewEdit(hash) {
  if (hash.length > 20000) throw new Error("The proposed edit is too large.");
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
