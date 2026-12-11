import { BrowserOAuthClient } from "@atproto/oauth-client-browser";
import { readReviewEdit, resolveOwnedEdit } from "../dist/apps/manage/handoff.js";
import metadata from "../dist/oauth-client-metadata.json";
import { publisherFetch } from "./publisher-fetch.js";
import { collections, findTargets, listing, prepareWrites, profile, store } from "./listing-writes.js";

const byId = (id) => document.getElementById(id);
const login = byId("publisher-login");
const account = byId("publisher-account");
const status = byId("publisher-status");
const editor = byId("app-editor");
const picker = byId("published-apps");
const storePicker = byId("store-apps");
let storeListings = [];
const dialog = byId("publish-confirm");
const confirm = byId("confirm-publish");
const signOut = byId("publisher-logout");
const publishStatus = byId("editor-status");
const pendingEditKey = "agentapps-publisher-title-proposal";
let session;
let saved = [];
let pending;

async function rpc(method, params, payload) {
  const query = params ? "?" + new URLSearchParams(params) : "";
  const init = payload instanceof File
    ? { method: "POST", body: payload, headers: { "Content-Type": payload.type } }
    : payload
      ? { method: "POST", body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } }
      : undefined;
  const response = await session.fetchHandler(`/xrpc/${method}${query}`, init);
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message || result.error || "The PDS request failed."), { code: result.error });
  return result;
}

async function list(collection) {
  const records = [];
  let cursor;
  do {
    const page = await rpc("com.atproto.repo.listRecords", { repo: session.did, collection, limit: 25, ...(cursor && { cursor }) });
    records.push(...page.records);
    cursor = page.cursor;
  } while (cursor);
  return records;
}

async function refreshListings(uri) {
  [saved, storeListings] = await Promise.all([list(listing), list(store)]);
  storePicker.replaceChildren(new Option("Choose a listing", ""));
  for (const record of storeListings) storePicker.add(new Option(record.value.name, record.uri));
  byId("store-import").hidden = !storeListings.length;
  picker.replaceChildren(new Option("New listing", ""));
  for (const record of saved) picker.add(new Option(record.value.name, record.uri));
  picker.value = uri ?? "";
}

function populate(fields) {
  for (const [name, value] of Object.entries(fields)) {
    const input = editor.elements.namedItem(name);
    if (!input) continue;
    if (input.type === "checkbox") input.checked = value;
    else input.value = value ?? "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

async function loadListing() {
  const record = saved.find(({ uri }) => uri === picker.value);
  if (!record) {
    editor.dispatchEvent(new Event("reset-listing"));
    return;
  }
  const { value } = record;
  const storeRecord = storeListings.find(({ uri, value: data }) =>
    uri === value.storeUri || data.externalUrl?.replace(/\/$/, "") === value.setupUrl?.replace(/\/$/, ""));
  editor.dispatchEvent(new Event("reset-listing"));
  populate({
    ...value, summary: value.description, description: storeRecord?.value.description,
    community: Boolean(value.profileUri), store: Boolean(storeRecord),
    slug: storeRecord?.value.slug, category: storeRecord?.value.categorySlug?.[0],
  });
  publishStatus.textContent = value.images?.length
    ? `${value.images.length} existing images will be kept unless replaced.`
    : "Existing listing loaded.";
}

picker.addEventListener("change", () => {
  storePicker.value = "";
  loadListing().catch((error) => { publishStatus.textContent = error.message; });
});
byId("drafts").addEventListener("change", () => { picker.value = ""; storePicker.value = ""; });
function loadStoreListing() {
  const record = storeListings.find(({ uri }) => uri === storePicker.value);
  picker.value = "";
  editor.dispatchEvent(new Event("reset-listing"));
  if (!record) return;
  const { value } = record;
  const isTabhoard = value.externalUrl?.replace(/\/$/, "") === "https://tabhoard.at";
  populate({
    name: value.name,
    summary: value.tagline,
    description: value.description,
    setupUrl: value.externalUrl,
    mcpUrl: value.links?.find(({ label }) => label === "MCP endpoint")?.url || (isTabhoard ? "https://tabhoard.at/mcp" : ""),
    sourceUrl: value.links?.find(({ type }) => type === "source")?.url,
    store: true,
    slug: value.slug,
    category: value.categorySlug?.[0],
  });
  publishStatus.textContent = "Existing AT Store listing loaded. Its current artwork will be kept unless replaced.";
}
storePicker.addEventListener("change", loadStoreListing);

byId("upload-screenshots").addEventListener("change", (event) => {
  const labels = [...event.target.files].map((file) => {
    const label = document.createElement("label");
    label.textContent = `Describe ${file.name}`;
    const input = document.createElement("input");
    input.maxLength = 300;
    input.required = true;
    label.append(input);
    return label;
  });
  byId("screenshot-alts").replaceChildren(...labels);
});

function selectedImages(draft) {
  const icon = byId("upload-icon").files[0];
  const cover = byId("upload-cover").files[0];
  const screenshots = Array.from(byId("upload-screenshots").files);
  const alts = Array.from(byId("screenshot-alts").querySelectorAll("input"));
  if (screenshots.length > 20) throw new Error("Choose up to 20 screenshots.");
  const images = [
    ...(icon ? [{ purpose: "icon", file: icon, alt: draft.name + " app icon" }] : []),
    ...(cover ? [{ purpose: "cover", file: cover, alt: draft.heroAlt }] : []),
    ...screenshots.map((file, index) => ({ purpose: "screenshot", file, alt: alts[index].value.trim() })),
  ];
  for (const { purpose, file, alt } of images) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size === 0) throw new Error("Choose a PNG, JPEG, WebP, or GIF image.");
    const limit = purpose === "icon" || draft.community ? 2 : 12;
    if (file.size > limit * 1_000_000) throw new Error(`${file.name} must be ${limit} MB or smaller for the selected destinations.`);
    if (!alt) throw new Error(`Add a description for ${file.name}.`);
  }
  return images;
}

editor.addEventListener("publish-listing", (event) => {
  if (!session || confirm.disabled) return;
  try {
    const draft = event.detail;
    const images = selectedImages(draft);
    pending = { draft, images, uri: picker.value, storeUri: storePicker.value };
    const destinations = ["Agent Apps", ...(draft.community ? ["Lexicon Community"] : []), ...(draft.store ? ["AT Store"] : [])];
    byId("publish-summary").textContent = `${draft.name} will be written to your public Atmosphere repository for ${destinations.join(", ")}.`;
    dialog.showModal();
  } catch (error) {
    publishStatus.textContent = error.message;
  }
});
byId("cancel-publish").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => { pending = undefined; });

confirm.addEventListener("click", async () => {
  if (!pending || !session) return;
  const { draft, images, uri, storeUri } = pending;
  confirm.disabled = true;
  signOut.disabled = true;
  dialog.close();
  publishStatus.textContent = "Checking your existing records…";
  try {
    const { cid: swapCommit } = await rpc("com.atproto.sync.getLatestCommit", { did: session.did });
    const records = Object.fromEntries(await Promise.all(collections.map(async (collection) => [collection, await list(collection)])));
    const known = saved.find((record) => record.uri === uri);
    if (known && !records[listing].some((record) => record.uri === uri && record.cid === known.cid)) {
      throw new Error("The listing changed since you opened it. Reload the page before editing it again.");
    }
    const knownStore = storeListings.find((record) => record.uri === storeUri);
    if (knownStore && !records[store].some((record) => record.uri === storeUri && record.cid === knownStore.cid)) {
      throw new Error("The AT Store listing changed since you opened it. Reload the page before editing it again.");
    }
    const targets = findTargets(records, draft, uri, storeUri);
    if (draft.store && !images.some(({ purpose }) => purpose === "icon") && !targets[store]?.value.icon) {
      throw new Error("Upload an icon file to create an AT Store listing.");
    }
    publishStatus.textContent = images.length ? "Uploading images to your Atmosphere account…" : "Publishing records…";
    const uploads = [];
    for (const { file, ...image } of images) {
      const { blob } = await rpc("com.atproto.repo.uploadBlob", undefined, file);
      uploads.push({ ...image, image: blob });
    }
    const writes = prepareWrites({ draft, targets, uploads, did: session.did, now: new Date().toISOString() });
    await rpc("com.atproto.repo.applyWrites", undefined, { repo: session.did, swapCommit, writes });
    const published = writes.map(({ collection, rkey }) => `at://${session.did}/${collection}/${rkey}`);
    byId("published-results").replaceChildren(...published.map((uri) => {
      const item = document.createElement("li");
      item.textContent = uri;
      return item;
    }));
    publishStatus.textContent = "Published to your Atmosphere account. Directory indexing can take longer.";
    for (const id of ["upload-icon", "upload-cover", "upload-screenshots"]) byId(id).value = "";
    byId("screenshot-alts").replaceChildren();
    await refreshListings(published[0]).catch(() => {
      publishStatus.textContent += " Reload this page to refresh your saved listings.";
    });
  } catch (error) {
    publishStatus.textContent = error.code === "InvalidSwap"
      ? "Your account changed while publishing. Review your current listings before trying again."
      : `Publishing could not be verified. ${error.message}`;
  } finally {
    confirm.disabled = false;
    signOut.disabled = false;
  }
});

editor.addEventListener("review-listing-edit", async ({ detail: { edit, accept } }) => {
  if (!session) {
    status.textContent = "Sign in with the listing’s publisher account to review this title change.";
    login.elements.handle.focus();
    return;
  }
  // Resolve only against the signed-in repo's imported records. Never convert
  // a missing edit target into a new listing.
  try {
    const { record } = resolveOwnedEdit(edit, session.did, { [listing]: saved, [store]: storeListings });
    if (edit.collection === store) {
      storePicker.value = record.uri;
      loadStoreListing();
    } else {
      storePicker.value = "";
      picker.value = record.uri;
      await loadListing();
    }
    populate({ name: edit.title });
    accept();
    publishStatus.textContent = "Proposed title loaded. Review the listing before publishing.";
    editor.elements.name.focus();
  } catch (error) {
    status.textContent = error.message;
  }
});

async function start() {
  const loopback = location.hostname === "127.0.0.1";
  if (!loopback && location.origin !== "https://agentapps.at") {
    status.textContent = "Open agentapps.at or use the 127.0.0.1 preview to sign in.";
    return;
  }
  const clientId = loopback
    ? "http://localhost?" + new URLSearchParams({ redirect_uri: location.origin + location.pathname, scope: metadata.scope })
    : metadata.client_id;
  // Use the SDK to generate DPoP keys, manage the OAuth exchange, and restore sessions.
  const client = await BrowserOAuthClient.load({ clientId, handleResolver: "https://bsky.social", fetch: publisherFetch });
  const restored = await client.init();
  session = restored?.session;
  if (restored && "state" in restored) {
    const pendingEdit = sessionStorage.getItem(pendingEditKey);
    sessionStorage.removeItem(pendingEditKey);
    if (pendingEdit && readReviewEdit(pendingEdit)) location.hash = pendingEdit;
  }
  login.hidden = Boolean(session);
  account.hidden = !session;
  status.textContent = "";
  if (session) {
    byId("publisher-identity").textContent = "Signed in as " + session.did;
    byId("publish-app").hidden = false;
    byId("published-picker").hidden = false;
  }
  login.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "Opening Atmosphere sign-in…";
    try {
      if (location.hash.startsWith("#edit=") && readReviewEdit(location.hash)) sessionStorage.setItem(pendingEditKey, location.hash);
      else sessionStorage.removeItem(pendingEditKey);
      await client.signInRedirect(login.elements.handle.value.trim().replace(/^@/, ""), { scope: metadata.scope });
    } catch (error) {
      status.textContent = error.message;
    }
  });
  signOut.addEventListener("click", async () => {
    try {
      await session.signOut();
      location.reload();
    } catch (error) {
      status.textContent = error.message;
    }
  });
  if (session) await refreshListings();
}

start().catch((error) => { status.textContent = "Sign-in unavailable. " + error.message; });
