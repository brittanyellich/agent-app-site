import { BrowserOAuthClient } from "@atproto/oauth-client-browser";
import metadata from "../dist/oauth-client-metadata.json";
import { adminDid, approvalCollection, resolveIdentity } from "./directory.js";
import { publisherFetch } from "./publisher-fetch.js";

const byId = (id) => document.getElementById(id);
const login = byId("admin-login");
const status = byId("admin-status");
const queueStatus = byId("queue-status");
const list = byId("publishers");
const adminScope = `atproto repo:${approvalCollection}?action=create&action=delete`;
let session;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function rpc(method, payload) {
  const response = await session.fetchHandler(`/xrpc/${method}`, {
    method: "POST", body: JSON.stringify(payload), headers: { "Content-Type": "application/json" },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || result.error || "The PDS request failed.");
  return result;
}

async function setApproval(did, approved) {
  if (approved) {
    await rpc("com.atproto.repo.createRecord", {
      repo: session.did, collection: approvalCollection, rkey: did, validate: false,
      record: { $type: approvalCollection, subject: did, createdAt: new Date().toISOString() },
    });
  } else {
    await rpc("com.atproto.repo.deleteRecord", { repo: session.did, collection: approvalCollection, rkey: did });
  }
}

function listingRow(app) {
  const row = element("li", "", "admin-listing");
  if (app.imageUrl) {
    const image = element("img");
    image.src = app.imageUrl;
    image.alt = "";
    image.loading = "lazy";
    row.append(image);
  } else {
    row.append(element("span", app.name.slice(0, 1).toUpperCase(), "admin-listing-placeholder"));
  }
  const text = element("div");
  const links = element("p", "", "admin-links");
  for (const [label, href] of [["Website", app.setupUrl], ["MCP endpoint", app.mcpUrl]]) {
    const link = element("a", label);
    link.href = href;
    link.rel = "noopener";
    links.append(link);
  }
  text.append(element("strong", app.name), element("p", app.description), links);
  row.append(text);
  return row;
}

function publisherCard({ did, handle, approved, apps }, canEdit) {
  const item = element("li", "", "admin-publisher");
  const head = element("div", "", "admin-publisher-head");
  const who = element("div");
  const name = element("a", handle ? "@" + handle : did);
  name.href = "https://bsky.app/profile/" + did;
  name.rel = "noopener";
  who.append(element("h3"), element("p", did, "admin-did"));
  who.firstChild.append(name);
  head.append(who, element("span", approved ? "In the library" : "Hidden", approved ? "admin-badge approved" : "admin-badge"));
  item.append(head);

  const listings = element("ul", "", "admin-listings");
  listings.setAttribute("aria-label", `Listings by ${handle ?? did}`);
  listings.append(...(apps.length ? apps.map(listingRow) : [element("li", "No valid listings found.", "admin-help")]));
  item.append(listings);

  if (canEdit) {
    const button = element("button", approved ? "Remove from library" : `Approve ${apps.length === 1 ? "listing" : "publisher"}`);
    button.type = "button";
    if (approved) button.className = "secondary";
    button.addEventListener("click", async () => {
      button.disabled = true;
      queueStatus.textContent = approved ? "Removing…" : "Approving…";
      try {
        await setApproval(did, !approved);
        await load(canEdit);
        queueStatus.textContent = `${handle ? "@" + handle : did} ${approved ? "was removed from" : "was approved for"} the library. It can take up to five minutes to update.`;
      } catch (error) {
        queueStatus.textContent = error.message;
        button.disabled = false;
      }
    });
    item.append(button);
  }
  return item;
}

function render(publishers, canEdit) {
  for (const [id, approved, empty] of [
    ["pending", false, "Nothing waiting. New publishers appear here after they publish a listing."],
    ["approved", true, "No approved publishers yet."],
  ]) {
    const group = publishers.filter((publisher) => publisher.approved === approved);
    byId(id + "-count").textContent = String(group.length);
    byId(id).replaceChildren(...(group.length
      ? group.map((publisher) => publisherCard(publisher, canEdit))
      : [element("li", empty, "admin-empty")]));
  }
}

async function load(canEdit) {
  const response = await fetch("/api/publishers");
  if (!response.ok) throw new Error("Publishers are unavailable. Try again shortly.");
  const { publishers } = await response.json();
  render(publishers, canEdit);
  queueStatus.textContent = canEdit ? "" : "Sign in with the admin account to approve or remove publishers.";
}

async function start() {
  const loopback = location.hostname === "127.0.0.1";
  if (!loopback && location.origin !== "https://agentapps.at") {
    status.textContent = "Open agentapps.at or use the 127.0.0.1 preview to sign in.";
    return load(false);
  }
  const redirectUri = location.origin + "/apps/admin/";
  const clientId = loopback
    ? "http://localhost?" + new URLSearchParams({ redirect_uri: redirectUri, scope: metadata.scope })
    : metadata.client_id;
  const client = await BrowserOAuthClient.load({ clientId, handleResolver: "https://bsky.social", fetch: publisherFetch });
  session = (await client.init())?.session;
  const scope = session ? (await session.getTokenInfo()).scope ?? "" : "";
  const canEdit = session?.did === adminDid && scope.split(" ").includes(adminScope.split(" ")[1]);

  login.hidden = canEdit;
  byId("admin-account").hidden = !session;
  if (session) {
    const handle = await resolveIdentity(session.did).then(({ handle }) => handle, () => undefined);
    byId("admin-identity").textContent = `Signed in as ${handle ? "@" + handle : session.did}${canEdit ? " · admin" : ""}`;
  }
  status.textContent = !session ? ""
    : session.did !== adminDid ? "This account is not the library admin. Sign out and sign in with the admin account."
    : canEdit ? "" : "Sign in again to grant approval access.";
  if (session && session.did !== adminDid) login.hidden = true;

  login.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = "Opening Atmosphere sign-in…";
    try {
      await client.signInRedirect(login.elements.handle.value.trim().replace(/^@/, ""), { scope: adminScope, redirect_uri: redirectUri });
    } catch (error) {
      status.textContent = error.message;
    }
  });
  byId("admin-logout").addEventListener("click", async () => {
    try {
      await session.signOut();
      location.reload();
    } catch (error) {
      status.textContent = error.message;
    }
  });
  await load(canEdit);
}

start().catch((error) => {
  status.textContent = "";
  queueStatus.textContent = error.message.startsWith("Publishers") ? error.message : "Admin sign-in unavailable. " + error.message;
});
