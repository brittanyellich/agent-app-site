import { BrowserOAuthClient } from "@atproto/oauth-client-browser";
import metadata from "../dist/oauth-client-metadata.json";
import { adminDid, approvalCollection } from "./directory.js";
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

function render(publishers, canEdit) {
  list.replaceChildren(...publishers.map(({ did, approved, apps }) => {
    const item = element("li", "", "admin-publisher");
    item.append(element("h3", did), element("p", approved ? "Approved — shown in the library" : "Not approved — hidden"));
    const appsList = element("ul");
    for (const app of apps) {
      const entry = element("li");
      const link = element("a", app.name);
      link.href = app.setupUrl;
      entry.append(link, document.createTextNode(` — ${app.description}`));
      appsList.append(entry);
    }
    if (!apps.length) appsList.append(element("li", "No valid listings found."));
    item.append(appsList);
    if (canEdit) {
      const button = element("button", approved ? "Remove approval" : "Approve");
      button.type = "button";
      if (approved) button.className = "secondary";
      button.addEventListener("click", async () => {
        button.disabled = true;
        queueStatus.textContent = approved ? "Removing approval…" : "Approving…";
        try {
          await setApproval(did, !approved);
          await load(canEdit);
          queueStatus.textContent = (approved ? "Approval removed. " : "Approved. ") + "The library updates within five minutes.";
        } catch (error) {
          queueStatus.textContent = error.message;
          button.disabled = false;
        }
      });
      item.append(button);
    }
    return item;
  }));
}

async function load(canEdit) {
  const response = await fetch("/api/publishers");
  if (!response.ok) throw new Error("Publishers are unavailable.");
  const { publishers } = await response.json();
  render(publishers, canEdit);
  queueStatus.textContent = publishers.length ? `${publishers.length} publishers found.` : "No publishers found yet.";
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
  if (session) byId("admin-identity").textContent = "Signed in as " + session.did;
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

start().catch((error) => { status.textContent = "Admin sign-in unavailable. " + error.message; });
